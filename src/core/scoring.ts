import type { AuditContext } from '../types/context.js';
import type { Rule, RuleResult, Category } from '../types/rule.js';
import type { AuditSummary, CategoryScore, Grade } from '../types/result.js';
import { isUnscoredWarn } from './severity.js';

export const CATEGORY_WEIGHTS: Record<Category, number> = {
  foundation: 20,
  interaction: 10,
  states: 20,
  accessibility: 25,
  forms: 15,
  production: 10,
};

/**
 * Scoring model:
 * - Only `check` rules that applied to the project count. Suggestions never move the score, and neither does
 *   a check the config sets to `warn` (unless a path override sets some of its findings to `error`).
 * - A check passes when it has no `error` finding (see severity.ts).
 * - Inside a category, each applicable check contributes its weight when it passes.
 * - Categories with no applicable checks drop out and the remaining category
 *   weights are re-normalized to 100, so a project is never rewarded or punished
 *   for features it does not have.
 */
export function calculateScore(
  results: RuleResult[],
  rules: Rule[],
  ctx: AuditContext,
  warnings: string[] = []
): AuditSummary {
  const ruleById = new Map(rules.map((r) => [r.id, r]));
  const categories = Object.keys(CATEGORY_WEIGHTS) as Category[];

  const scored = results.filter((r) => {
    const rule = ruleById.get(r.ruleId);
    return rule && rule.kind === 'check' && !r.notApplicable && !isUnscoredWarn(r);
  });

  const raw = categories.map((category) => {
    const inCategory = scored.filter((r) => ruleById.get(r.ruleId)!.category === category);
    const totalWeight = inCategory.reduce((s, r) => s + ruleById.get(r.ruleId)!.weight, 0);
    const passed = inCategory.filter((r) => r.passed);
    const earnedWeight = passed.reduce((s, r) => s + ruleById.get(r.ruleId)!.weight, 0);
    return { category, totalWeight, earnedWeight, passed: passed.length, total: inCategory.length };
  });

  const applicableWeight = raw
    .filter((c) => c.totalWeight > 0)
    .reduce((s, c) => s + CATEGORY_WEIGHTS[c.category], 0);

  const categoryScores: CategoryScore[] = raw.map((c) => {
    const applicable = c.totalWeight > 0;
    const maxNormalized = applicable && applicableWeight > 0 ? (CATEGORY_WEIGHTS[c.category] / applicableWeight) * 100 : 0;
    const ratio = applicable ? c.earnedWeight / c.totalWeight : 0;
    return {
      category: c.category,
      score: c.earnedWeight,
      maxScore: c.totalWeight,
      normalizedScore: round2(ratio * maxNormalized),
      maxNormalizedScore: round2(maxNormalized),
      passedRules: c.passed,
      totalRules: c.total,
      applicable,
    };
  });

  const totalScore =
    applicableWeight === 0 ? 100 : Math.round(categoryScores.reduce((s, cs) => s + cs.normalizedScore, 0));

  return {
    totalScore,
    grade: getGrade(totalScore),
    categoryScores,
    results,
    projectRoot: ctx.root,
    framework: ctx.framework,
    filesScanned: ctx.files.length,
    timestamp: new Date().toISOString(),
    warnings,
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function getGrade(score: number): Grade {
  if (score >= 90) return 'A';
  if (score >= 80) return 'B';
  if (score >= 70) return 'C';
  if (score >= 60) return 'D';
  return 'F';
}
