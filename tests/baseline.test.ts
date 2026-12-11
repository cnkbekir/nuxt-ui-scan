import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  applyBaseline,
  createBaseline,
  fingerprint,
  newCheckFindings,
  readBaseline,
  serializeBaseline,
} from '../src/core/baseline.js';
import { reportGitHubAnnotations, reportSARIF } from '../src/reporters/sarif.js';
import type { AuditSummary } from '../src/types/result.js';
import type { Rule, RuleResult, RuleViolation } from '../src/types/rule.js';

const rules: Rule[] = [
  { id: 'CHK_1', name: 'Check One', category: 'accessibility', kind: 'check', weight: 10, description: '', check: () => ({}) as RuleResult },
  { id: 'SUG_1', name: 'Suggestion One', category: 'interaction', kind: 'suggestion', weight: 0, description: '', check: () => ({}) as RuleResult },
];

function v(file: string, evidence: string, line?: number): RuleViolation {
  return { filePath: `/project/${file}`, line, evidence, fixSuggestion: 'Fix it.' };
}

function summary(checks: RuleViolation[], suggestions: RuleViolation[] = []): AuditSummary {
  return {
    totalScore: 50,
    grade: 'F',
    categoryScores: [],
    results: [
      { ruleId: 'CHK_1', passed: checks.length === 0, confidence: 'high', kind: 'check', violations: checks },
      { ruleId: 'SUG_1', passed: suggestions.length === 0, confidence: 'medium', kind: 'suggestion', violations: suggestions },
    ],
    projectRoot: '/project',
    framework: 'nuxt',
    filesScanned: 2,
    timestamp: '',
    warnings: [],
  };
}

describe('baseline', () => {
  it('fingerprints ignore line numbers and whitespace but not rule, path or evidence', () => {
    const a = fingerprint('CHK_1', 'app.vue', '<UButton\n   icon="x" />');
    expect(a).toBe(fingerprint('CHK_1', 'app.vue', '<UButton icon="x" />'));
    expect(a).not.toBe(fingerprint('CHK_2', 'app.vue', '<UButton icon="x" />'));
    expect(a).not.toBe(fingerprint('CHK_1', 'pages/index.vue', '<UButton icon="x" />'));
    expect(a).not.toBe(fingerprint('CHK_1', 'app.vue', '<UButton icon="y" />'));
  });

  it('records project-relative paths and counts identical findings', () => {
    const b = createBaseline(summary([v('app.vue', '<UButton />', 3), v('app.vue', '<UButton />', 9)], [v('app.vue', 'No toast')]));
    expect(b.version).toBe(1);
    expect(b.findings).toHaveLength(2);
    expect(b.findings.find((f) => f.ruleId === 'CHK_1')).toMatchObject({ file: 'app.vue', count: 2, evidence: '<UButton />' });
  });

  it('marks only findings beyond the baseline as new, whatever their line', () => {
    const b = createBaseline(summary([v('app.vue', '<UButton />', 3), v('a.vue', '<UInput />', 1)]));
    // The button moved down and a second identical one appeared; the input was fixed.
    const now = summary([v('app.vue', '<UButton />', 20), v('app.vue', '<UButton />', 30)], [v('app.vue', 'No toast')]);
    const cmp = applyBaseline(now, b);
    expect(cmp).toEqual({ newFindings: 2, knownFindings: 1, resolvedFindings: 1 });
    expect(now.results[0]!.violations.map((x) => x.baselineState)).toEqual(['known', 'new']);
    expect(now.baseline).toEqual(cmp);
    // The new suggestion does not count as a failing issue.
    expect(newCheckFindings(now)).toBe(1);
  });

  it('round-trips through a file and rejects a missing or malformed one', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nus-baseline-'));
    const file = path.join(dir, 'baseline.json');
    expect(() => readBaseline(file)).toThrow(/--update-baseline/);
    const b = createBaseline(summary([v('app.vue', '<UButton />', 3)]));
    fs.writeFileSync(file, serializeBaseline(b));
    expect(readBaseline(file)).toEqual(b);
    fs.writeFileSync(file, '{"nope":1}');
    expect(() => readBaseline(file)).toThrow(/findings/);
    fs.writeFileSync(file, JSON.stringify({ version: 2, findings: [] }));
    expect(() => readBaseline(file)).toThrow(/version 2/);
    fs.writeFileSync(file, JSON.stringify({ version: 1, findings: [{ fingerprint: 'x', count: 1.5 }] }));
    expect(() => readBaseline(file)).toThrow(/malformed/);
  });

  it('SARIF carries the fingerprint and baselineState; annotations skip known findings', () => {
    const s = summary([v('app.vue', '<UButton />', 3), v('app.vue', '<UInput />', 5)]);
    applyBaseline(s, createBaseline(summary([v('app.vue', '<UButton />', 1)])));

    const run = JSON.parse(reportSARIF(s, rules, '1.0.0')).runs[0];
    expect(run.results[0].partialFingerprints['nuxtUiScan/v1']).toBe(`${fingerprint('CHK_1', 'app.vue', '<UButton />')}:1`);
    expect(run.results.map((r: { baselineState: string }) => r.baselineState)).toEqual(['unchanged', 'new']);
    expect(run.properties.baseline).toEqual({ newFindings: 1, knownFindings: 1, resolvedFindings: 0 });

    const annotations = reportGitHubAnnotations(s, rules).split('\n');
    expect(annotations).toHaveLength(1);
    expect(annotations[0]).toContain('line=5');
  });

  it('SARIF numbers identical findings so code scanning keeps them apart', () => {
    const run = JSON.parse(reportSARIF(summary([v('app.vue', '<UButton />', 3), v('app.vue', '<UButton />', 9)]), rules, '1.0.0')).runs[0];
    const fps = run.results.map((r: { partialFingerprints: Record<string, string> }) => r.partialFingerprints['nuxtUiScan/v1']);
    expect(fps[0]).toMatch(/:1$/);
    expect(fps[1]).toMatch(/:2$/);
  });

  it('treats relative and absolute paths the same', () => {
    const rel = summary([{ filePath: './app.vue', evidence: '<UButton />', fixSuggestion: '' }]);
    const abs = summary([v('app.vue', '<UButton />')]);
    expect(createBaseline(rel).findings[0]!.file).toBe('app.vue');
    expect(createBaseline(rel).findings[0]!.fingerprint).toBe(createBaseline(abs).findings[0]!.fingerprint);
  });

  it('SARIF has no baselineState without a baseline', () => {
    const run = JSON.parse(reportSARIF(summary([v('app.vue', '<UButton />', 3)]), rules, '1.0.0')).runs[0];
    expect(run.results[0].baselineState).toBeUndefined();
    expect(run.results[0].partialFingerprints['nuxtUiScan/v1']).toMatch(/^[0-9a-f]{32}:1$/);
    expect(run.properties.baseline).toBeUndefined();
  });
});
