import { describe, expect, it } from 'vitest';
import { parseConfig } from '../src/core/config.js';
import { runAudit } from '../src/core/runner.js';
import { computeFixes } from '../src/core/fixer.js';
import { applyRuleConfig, errorFindings, warnFindings } from '../src/core/severity.js';
import { reportGitHubAnnotations, reportSARIF } from '../src/reporters/sarif.js';
import { generateAIPrompt } from '../src/reporters/ai-prompt.js';
import { applyBaseline, createBaseline, newCheckFindings } from '../src/core/baseline.js';
import type { Rule, RuleResult } from '../src/types/rule.js';
import { ctx, sfc } from './helpers.js';

// Two checks in one category and a suggestion; CHK_A flags every file, CHK_B passes.
const rules: Rule[] = [
  {
    id: 'CHK_A',
    name: 'Check A',
    category: 'accessibility',
    kind: 'check',
    weight: 10,
    description: '',
    check: (c) => ({
      ruleId: 'CHK_A',
      passed: false,
      confidence: 'high',
      violations: c.files.map((f) => ({ filePath: f.filePath, line: 1, evidence: `<a ${f.relativePath}>`, fixSuggestion: 'Fix.' })),
    }),
  },
  { id: 'CHK_B', name: 'Check B', category: 'accessibility', kind: 'check', weight: 10, description: '', check: () => ({ ruleId: 'CHK_B', passed: true, confidence: 'high', violations: [] }) },
  {
    id: 'SUG_1',
    name: 'Suggestion',
    category: 'interaction',
    kind: 'suggestion',
    weight: 0,
    description: '',
    check: () => ({ ruleId: 'SUG_1', passed: false, confidence: 'low', violations: [{ filePath: '/project/app.vue', evidence: 'x', fixSuggestion: 'Do.' }] }),
  },
];

const files = { 'app.vue': sfc('<div />'), 'docs/demo.vue': sfc('<div />') };
const result = (s: { results: RuleResult[] }, id: string) => s.results.find((r) => r.ruleId === id)!;

describe('parseConfig', () => {
  it('reads rules and overrides, reports bad entries, and moves rules off everywhere to ignoreRules', () => {
    const errors: string[] = [];
    const cfg = parseConfig(
      {
        ignoreRules: ['X_1'],
        rules: { A: 'warn', B: 'off', C: 'off', D: 'loud' },
        overrides: [{ files: 'docs/**', rules: { C: 'error' } }, { files: [''], rules: { A: 'off' } }, 'nope', { files: 'x', rules: {} }],
      },
      (m) => errors.push(m)
    );
    expect(cfg.rules).toEqual({ A: 'warn', B: 'off', C: 'off' });
    expect(cfg.overrides).toEqual([{ files: ['docs/**'], rules: { C: 'error' } }]);
    // C is turned back on for docs/**, so it still runs.
    expect(cfg.ignoreRules).toEqual(['X_1', 'B']);
    expect(errors).toHaveLength(4);
    expect(errors[0]).toContain('rules.D');
  });

  it('returns the old shape without rules or overrides', () => {
    expect(parseConfig({ ignoreRules: ['A'] })).toEqual({ framework: undefined, ignoreRules: ['A'], ignorePaths: undefined });
  });
});

describe('severity', () => {
  it('a check at warn is reported but not scored', async () => {
    const base = await runAudit(ctx(files), { ruleSet: rules });
    expect(base.totalScore).toBe(50);
    const s = await runAudit(ctx(files), { ruleSet: rules, rules: { CHK_A: 'warn' } });
    expect(s.totalScore).toBe(100);
    const a = result(s, 'CHK_A');
    expect(a).toMatchObject({ severity: 'warn', passed: true });
    expect(a.violations).toHaveLength(2);
    expect(errorFindings(a)).toHaveLength(0);
  });

  it('an override can turn a rule off or down for some paths only', async () => {
    const off = await runAudit(ctx(files), { ruleSet: rules, overrides: [{ files: ['docs/**'], rules: { CHK_A: 'off' } }] });
    expect(result(off, 'CHK_A').violations.map((v) => v.filePath)).toEqual(['/project/app.vue']);
    expect(off.totalScore).toBe(50);

    const warn = await runAudit(ctx(files), { ruleSet: rules, overrides: [{ files: ['**/*.vue'], rules: { CHK_A: 'warn' } }] });
    const a = result(warn, 'CHK_A');
    expect(a.severity).toBeUndefined();
    expect(a.violations.every((v) => v.severity === 'warn')).toBe(true);
    // No error finding left: the check passes and counts towards the score.
    expect(a.passed).toBe(true);
    expect(warn.totalScore).toBe(100);
  });

  it('the last matching override wins, and a rule off everywhere can be turned on for a path', async () => {
    const s = await runAudit(ctx(files), {
      ruleSet: rules,
      rules: { CHK_A: 'off' },
      overrides: [{ files: ['docs/**'], rules: { CHK_A: 'warn' } }, { files: ['docs/demo.vue'], rules: { CHK_A: 'error' } }],
    });
    const a = result(s, 'CHK_A');
    expect(a.violations.map((v) => v.filePath)).toEqual(['/project/docs/demo.vue']);
    expect(a.passed).toBe(false);

    // Off everywhere, warn in docs: reported, but neither passes nor fails the score.
    const w = await runAudit(ctx(files), { ruleSet: rules, rules: { CHK_A: 'off' }, overrides: [{ files: ['docs/**'], rules: { CHK_A: 'warn' } }] });
    expect(result(w, 'CHK_A')).toMatchObject({ severity: 'warn', passed: true });
    expect(w.categoryScores.find((c) => c.category === 'accessibility')!.totalRules).toBe(1);
  });

  it('a suggestion at error fails --fail-on error but does not move the score', async () => {
    const s = await runAudit(ctx(files), { ruleSet: rules, rules: { SUG_1: 'error' } });
    const sug = result(s, 'SUG_1');
    expect(sug.severity).toBe('error');
    expect(errorFindings(sug)).toHaveLength(1);
    expect(s.totalScore).toBe(50);
    expect(generateAIPrompt(s, rules)).toMatch(/## Required fixes[\s\S]*SUG_1[\s\S]*$/);
  });

  it('reporters and the baseline follow the severity', async () => {
    const s = await runAudit(ctx(files), { ruleSet: rules, overrides: [{ files: ['docs/**'], rules: { CHK_A: 'warn' } }] });
    const levels = JSON.parse(reportSARIF(s, rules, '1.0.0')).runs[0].results.map((r: { level: string }) => r.level);
    expect(levels).toEqual(['warning', 'note', 'note']);
    const annotations = reportGitHubAnnotations(s, rules);
    expect(annotations).toMatch(/^::warning file=app.vue/m);
    expect(annotations).toMatch(/^::notice file=docs\/demo.vue/m);
    const prompt = generateAIPrompt(s, rules);
    expect(prompt.indexOf('docs/demo.vue')).toBeGreaterThan(prompt.indexOf('## Optional improvements'));

    // Only new error findings fail a baseline run.
    applyBaseline(s, createBaseline({ ...s, results: [] }));
    expect(newCheckFindings(s)).toBe(1);
  });

  it('does not change results without config, and never changes its input', () => {
    const input: RuleResult[] = [{ ruleId: 'CHK_A', kind: 'check', passed: false, confidence: 'high', violations: [{ filePath: '/project/a.vue', evidence: 'x', fixSuggestion: '' }] }];
    expect(applyRuleConfig(input, {}, '/project')).toBe(input);
    const out = applyRuleConfig(input, { overrides: [{ files: ['a.vue'], rules: { CHK_A: 'warn' } }] }, '/project');
    expect(warnFindings(out[0]!)).toHaveLength(1);
    expect(input[0]!.violations[0]!.severity).toBeUndefined();
    expect(input[0]!.passed).toBe(false);
  });

  it('the fixer leaves paths an override turns off alone', () => {
    const code = sfc('<UModal v-model="open" />', 'const open = ref(false)');
    const c = ctx({ 'app.vue': code, 'docs/demo.vue': code });
    const all = computeFixes(c).map((f) => f.relativePath);
    expect(all).toEqual(expect.arrayContaining(['app.vue', 'docs/demo.vue']));
    const some = computeFixes(c, [], { overrides: [{ files: ['docs/**'], rules: { INTERACTION_006: 'off' } }] }).map((f) => f.relativePath);
    expect(some).toEqual(['app.vue']);
  });
});
