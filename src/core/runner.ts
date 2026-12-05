import type { AuditContext } from '../types/context.js';
import type { Rule, RuleResult } from '../types/rule.js';
import type { AuditSummary } from '../types/result.js';
import { calculateScore } from './scoring.js';
import { rules as defaultRules } from '../rules/index.js';

export interface RunAuditOptions {
  ruleSet?: Rule[];
  ignoreRules?: string[];
}

export function selectRules(ctx: AuditContext, baseRules: Rule[], ignoreRules: string[] = []): Rule[] {
  const ignoreSet = new Set(ignoreRules);
  return baseRules.filter((rule) => {
    if (ignoreSet.has(rule.id)) return false;
    if (rule.framework === 'nuxt' && !ctx.isNuxt) return false;
    if (rule.framework === 'vue-spa' && ctx.isNuxt) return false;
    return true;
  });
}

export async function runAudit(ctx: AuditContext, options?: RunAuditOptions | Rule[]): Promise<AuditSummary> {
  const opts: RunAuditOptions = Array.isArray(options) ? { ruleSet: options } : (options ?? {});
  const rulesToRun = selectRules(ctx, opts.ruleSet ?? defaultRules, opts.ignoreRules);

  const results: RuleResult[] = [];
  const warnings: string[] = [];

  for (const rule of rulesToRun) {
    try {
      const res = await rule.check(ctx);
      results.push({ ...res, ruleId: rule.id, kind: rule.kind });
    } catch (error) {
      // A crashing rule must never abort the scan or move the score.
      const name = error instanceof Error ? error.name : 'Error';
      warnings.push(`Rule ${rule.id} could not complete (${name}); its result is excluded from the score.`);
      results.push({
        ruleId: rule.id,
        kind: rule.kind,
        passed: true,
        confidence: 'low',
        violations: [],
        notApplicable: true,
      });
    }
  }

  return calculateScore(results, rulesToRun, ctx, warnings);
}
