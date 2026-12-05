import type { AuditSummary } from '../types/result.js';
import type { Rule } from '../types/rule.js';

export function reportJSON(summary: AuditSummary, rules: Rule[] = []): string {
  const ruleById = new Map(rules.map((r) => [r.id, r]));
  const results = summary.results.map((r) => {
    const rule = ruleById.get(r.ruleId);
    return rule ? { ...r, name: rule.name, category: rule.category, kind: rule.kind } : r;
  });
  return JSON.stringify({ ...summary, results }, null, 2);
}
