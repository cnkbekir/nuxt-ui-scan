import { describe, expect, it } from 'vitest';
import { runAudit } from '../src/core/runner.js';
import { reportJSON } from '../src/reporters/json.js';
import { generateAIPrompt } from '../src/reporters/ai-prompt.js';
import { reportGitHubAnnotations, reportSARIF } from '../src/reporters/sarif.js';
import type { Rule } from '../src/types/rule.js';
import { ctx } from './helpers.js';

const mockRules: Rule[] = [
  {
    id: 'CHK_1',
    name: 'Check One',
    category: 'accessibility',
    kind: 'check',
    weight: 10,
    description: 'Check desc',
    check: () => ({
      ruleId: 'CHK_1',
      passed: false,
      confidence: 'high',
      violations: [{ filePath: '/project/app.vue', line: 4, evidence: '<UButton />', fixSuggestion: 'Add aria-label.' }],
    }),
  },
  {
    id: 'SUG_1',
    name: 'Suggestion One',
    category: 'interaction',
    kind: 'suggestion',
    weight: 0,
    description: 'Suggestion desc',
    check: () => ({
      ruleId: 'SUG_1',
      passed: false,
      confidence: 'medium',
      violations: [{ filePath: '/project/app.vue', evidence: 'Missing toast', fixSuggestion: 'Use useToast().' }],
    }),
  },
];

describe('reporters', () => {
  it('reportJSON outputs valid JSON with summary fields and enriched rule metadata', async () => {
    const summary = await runAudit(ctx({}), mockRules);
    const parsed = JSON.parse(reportJSON(summary, mockRules));

    expect(parsed.totalScore).toBe(0);
    expect(parsed.grade).toBe('F');
    expect(parsed.framework).toBe('unknown');
    expect(parsed.warnings).toEqual([]);
    expect(parsed.results).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ ruleId: 'CHK_1', name: 'Check One', category: 'accessibility', kind: 'check' }),
        expect.objectContaining({ ruleId: 'SUG_1', name: 'Suggestion One', category: 'interaction', kind: 'suggestion' }),
      ])
    );
  });

  it('generateAIPrompt separates Required fixes and Optional improvements', async () => {
    const summary = await runAudit(ctx({}), mockRules);
    const md = generateAIPrompt(summary, mockRules);

    expect(md).toContain('## Required fixes');
    expect(md).toContain('### CHK_1 — Check One');
    expect(md).toContain('`app.vue:4`');
    expect(md).toContain('## Optional improvements');
    expect(md).toContain('### SUG_1 — Suggestion One');
  });

  it('generateAIPrompt outputs clean message when no issues exist', async () => {
    const passingRule: Rule = {
      ...mockRules[0],
      check: () => ({ ruleId: 'CHK_1', passed: true, confidence: 'high', violations: [] }),
    };
    const summary = await runAudit(ctx({}), [passingRule]);
    const md = generateAIPrompt(summary, [passingRule]);

    expect(md).toContain('No issues found.');
    expect(md).not.toContain('## Required fixes');
  });

  it('reportSARIF emits a SARIF 2.1.0 run with repo-relative locations and kind-based levels', async () => {
    const summary = { ...(await runAudit(ctx({}), mockRules)), projectRoot: '/project' };
    const log = JSON.parse(reportSARIF(summary, mockRules, '1.2.3', { baseDir: '/' }));

    expect(log.version).toBe('2.1.0');
    const run = log.runs[0];
    expect(run.tool.driver).toMatchObject({ name: 'nuxt-ui-scan', version: '1.2.3' });
    expect(run.tool.driver.rules.map((r: any) => r.id)).toEqual(['CHK_1', 'SUG_1']);
    expect(run.tool.driver.rules[0].helpUri).toBe('https://cnkbekir.github.io/nuxt-ui-scan/rules/chk-1');
    expect(run.properties).toMatchObject({ score: summary.totalScore, grade: summary.grade });

    const [check, suggestion] = run.results;
    expect(check).toMatchObject({ ruleId: 'CHK_1', ruleIndex: 0, level: 'warning' });
    expect(check.locations[0].physicalLocation).toEqual({
      artifactLocation: { uri: 'project/app.vue', uriBaseId: '%SRCROOT%' },
      region: { startLine: 4 },
    });
    expect(check.message.text).toContain('Add aria-label.');
    // Project-level finding without a line still gets a region for code scanning.
    expect(suggestion).toMatchObject({ ruleId: 'SUG_1', level: 'note' });
    expect(suggestion.locations[0].physicalLocation.region).toEqual({ startLine: 1 });
  });

  it('reportSARIF falls back to project-relative paths outside the base dir', async () => {
    const summary = { ...(await runAudit(ctx({}), mockRules)), projectRoot: '/project' };
    const log = JSON.parse(reportSARIF(summary, mockRules, '1.0.0', { baseDir: '/elsewhere' }));
    expect(log.runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri).toBe('app.vue');
  });

  it('reportGitHubAnnotations emits escaped workflow commands', async () => {
    const rules: Rule[] = [
      {
        ...mockRules[0],
        check: () => ({
          ruleId: 'CHK_1',
          passed: false,
          confidence: 'high',
          violations: [{ filePath: '/project/a,b.vue', line: 4, column: 3, evidence: '<x>', fixSuggestion: '100% fixed\nnext: line' }],
        }),
      },
      mockRules[1],
    ];
    const summary = { ...(await runAudit(ctx({}), rules)), projectRoot: '/project' };
    const lines = reportGitHubAnnotations(summary, rules).split('\n');

    expect(lines[0]).toBe('::warning file=a%2Cb.vue,line=4,col=3,title=CHK_1 Check One::100%25 fixed%0Anext: line%0A%0AFound: <x>');
    expect(lines[1]).toMatch(/^::notice file=app.vue,title=SUG_1 Suggestion One::/);
  });
});
