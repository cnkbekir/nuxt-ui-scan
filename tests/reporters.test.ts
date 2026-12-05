import { describe, expect, it } from 'vitest';
import { runAudit } from '../src/core/runner.js';
import { reportJSON } from '../src/reporters/json.js';
import { generateAIPrompt } from '../src/reporters/ai-prompt.js';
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
});
