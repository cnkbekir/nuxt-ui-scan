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
    if (isBelowNuxtUi(ctx, rule)) return false;
    return true;
  });
}

/** True when the project's @nuxt/ui major is known and older than the rule supports. */
export function isBelowNuxtUi(ctx: AuditContext, rule: Pick<Rule, 'minNuxtUi'>): boolean {
  return rule.minNuxtUi !== undefined && ctx.nuxtUiMajor !== undefined && ctx.nuxtUiMajor < rule.minNuxtUi;
}

export async function runAudit(ctx: AuditContext, options?: RunAuditOptions | Rule[]): Promise<AuditSummary> {
  const opts: RunAuditOptions = Array.isArray(options) ? { ruleSet: options } : (options ?? {});
  const rulesToRun = selectRules(ctx, opts.ruleSet ?? defaultRules, opts.ignoreRules);

  const results: RuleResult[] = [];
  const warnings: string[] = [];

  const versionSkipped = (opts.ruleSet ?? defaultRules).filter((r) => isBelowNuxtUi(ctx, r)).map((r) => r.id);
  if (versionSkipped.length > 0) {
    warnings.push(
      `Nuxt UI v${ctx.nuxtUiMajor} detected: skipped ${versionSkipped.join(', ')}, which only apply to Nuxt UI v3+.`
    );
  }

  const layerSkipped: string[] = [];
  const packageSkipped: string[] = [];

  for (const rule of rulesToRun) {
    try {
      const res = await rule.check(ctx);
      if (rule.layerProvidable && !res.passed && (ctx.nuxtLayers.length > 0 || ctx.packageKind !== 'app')) {
        // The missing piece may come from the layer, which is not scanned, or from the app that consumes
        // this module / layer / library: don't guess.
        (ctx.packageKind !== 'app' ? packageSkipped : layerSkipped).push(rule.id);
        results.push({ ruleId: rule.id, kind: rule.kind, passed: true, confidence: 'low', violations: [], notApplicable: true });
        continue;
      }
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

  if (layerSkipped.length > 0) {
    warnings.push(
      `Extends Nuxt layer ${ctx.nuxtLayers.join(', ')}: skipped ${layerSkipped.join(', ')}, which the layer may provide.`
    );
  }

  if (packageSkipped.length > 0) {
    const what = { 'nuxt-module': 'a Nuxt module', 'nuxt-layer': 'a Nuxt layer', library: 'a component library', app: 'an app' }[ctx.packageKind];
    warnings.push(
      `This package looks like ${what}: skipped ${packageSkipped.join(', ')}, which the consuming app provides.`
    );
  }

  return calculateScore(results, rulesToRun, ctx, warnings);
}
