import type { AuditContext } from '../types/context.js';
import type { Rule, RuleResult } from '../types/rule.js';
import type { AuditSummary } from '../types/result.js';
import { calculateScore } from './scoring.js';
import { applyRuleConfig, type RuleConfig } from './severity.js';
import { rules as defaultRules } from '../rules/index.js';

export interface RunAuditOptions extends RuleConfig {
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

const NOT_APPLICABLE = (rule: Rule): RuleResult => ({
  ruleId: rule.id,
  kind: rule.kind,
  passed: true,
  confidence: 'low',
  violations: [],
  notApplicable: true,
});

/**
 * A failed app-shell rule whose missing piece may come from somewhere that is not scanned: a Nuxt layer, or the
 * app that consumes this module / layer / library.
 */
function providedElsewhere(ctx: AuditContext, rule: Rule, res: RuleResult): boolean {
  if (!rule.layerProvidable || res.passed) return false;
  // @nuxt/ui-pro registers the module and its CSS but ships no layout, so it cannot hold a skip link, a color mode
  // switch or breadcrumbs (the suggestions).
  const layers = rule.kind === 'suggestion' ? ctx.nuxtLayers.filter((l) => l !== '@nuxt/ui-pro') : ctx.nuxtLayers;
  return layers.length > 0 || ctx.packageKind !== 'app';
}

/**
 * Runs one rule without awaiting, with the same outcome it has in runAudit. For callers that cannot await
 * (ESLint rules). A rule that crashes, returns a promise or may be provided elsewhere reports nothing.
 */
export function runRuleSync(ctx: AuditContext, rule: Rule): RuleResult {
  try {
    const res = rule.check(ctx);
    if (res instanceof Promise) {
      res.catch(() => {});
      return NOT_APPLICABLE(rule);
    }
    if (providedElsewhere(ctx, rule, res)) return NOT_APPLICABLE(rule);
    return { ...res, ruleId: rule.id, kind: rule.kind };
  } catch {
    return NOT_APPLICABLE(rule);
  }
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
      if (providedElsewhere(ctx, rule, res)) {
        // Don't guess what the layer or the consuming app provides.
        (ctx.packageKind !== 'app' ? packageSkipped : layerSkipped).push(rule.id);
        results.push(NOT_APPLICABLE(rule));
        continue;
      }
      results.push({ ...res, ruleId: rule.id, kind: rule.kind });
    } catch (error) {
      // A crashing rule must never abort the scan or move the score.
      const name = error instanceof Error ? error.name : 'Error';
      warnings.push(`Rule ${rule.id} could not complete (${name}); its result is excluded from the score.`);
      results.push(NOT_APPLICABLE(rule));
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

  return calculateScore(applyRuleConfig(results, opts, ctx.root), rulesToRun, ctx, warnings);
}
