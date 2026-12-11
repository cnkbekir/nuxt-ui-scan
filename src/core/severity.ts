import path from 'node:path';
import picomatch from 'picomatch';
import type { RuleKind, RuleResult, RuleViolation } from '../types/rule.js';

/**
 * Per-rule severity from `.scanrc.json` (`rules` and `overrides`).
 *
 * - `off`: not reported. A rule that is `off` everywhere is not run at all (see config.ts).
 * - `warn`: reported, not scored, never fails the run (except `--fail-on warn`).
 * - `error`: scored (checks) and fails `--fail-on error` and a `--baseline` run.
 *
 * Defaults: checks are `error`, suggestions `warn`. Overrides apply in order, the last match wins.
 */
export type Severity = 'off' | 'warn' | 'error';
export type ReportedSeverity = Exclude<Severity, 'off'>;

export interface RuleOverride {
  /** Globs relative to the project root, e.g. `app/components/content/examples/**`. */
  files: string[];
  rules: Record<string, Severity>;
}

export interface RuleConfig {
  rules?: Record<string, Severity>;
  overrides?: RuleOverride[];
}

export const SEVERITIES: readonly Severity[] = ['off', 'warn', 'error'];

export function isSeverity(v: unknown): v is Severity {
  return typeof v === 'string' && (SEVERITIES as readonly string[]).includes(v);
}

export function defaultSeverity(kind: RuleKind | undefined): ReportedSeverity {
  return kind === 'suggestion' ? 'warn' : 'error';
}

/** Effective severity of one finding: its own (path override), else the rule's, else the kind's default. */
export function violationSeverity(r: Pick<RuleResult, 'kind' | 'severity'>, v: Pick<RuleViolation, 'severity'>): ReportedSeverity {
  return v.severity ?? r.severity ?? defaultSeverity(r.kind);
}

/** True when the config changes anything, so callers can skip the work. */
export function hasRuleConfig(cfg: RuleConfig | undefined): cfg is RuleConfig {
  return Boolean(cfg && ((cfg.rules && Object.keys(cfg.rules).length > 0) || (cfg.overrides && cfg.overrides.length > 0)));
}

type Matcher = { match: (rel: string) => boolean; rules: Record<string, Severity> };

/** Returns a function giving the severity of `ruleId` for a file, or undefined when the config does not set it. */
export function createSeverityResolver(cfg: RuleConfig, root: string) {
  const matchers: Matcher[] = (cfg.overrides ?? []).map((o) => ({ match: picomatch(o.files, { dot: true }), rules: o.rules }));
  return (ruleId: string, filePath: string): Severity | undefined => {
    let sev = cfg.rules?.[ruleId];
    const relevant = matchers.filter((m) => ruleId in m.rules);
    if (relevant.length === 0) return sev;
    const rel = path.relative(root, path.resolve(root, filePath)).split(path.sep).join('/');
    for (const m of relevant) if (m.match(rel)) sev = m.rules[ruleId];
    return sev;
  };
}

/**
 * Applies the severity config to rule results (new objects; the input is not changed):
 * drops `off` findings, tags the ones whose severity differs from the rule's, sets `RuleResult.severity`
 * when the rule's differs from its kind's default, and makes a check `passed` when no `error` finding is left.
 */
export function applyRuleConfig(results: RuleResult[], cfg: RuleConfig | undefined, root: string): RuleResult[] {
  if (!hasRuleConfig(cfg)) return results;
  const resolve = createSeverityResolver(cfg, root);
  return results.map((r) => {
    if (r.notApplicable) return r;
    const def = defaultSeverity(r.kind);
    const configured = cfg.rules?.[r.ruleId];
    // A rule `off` everywhere but turned on for some paths: findings elsewhere are dropped, the rest keep their own
    // severity, and the rule counts as `warn` so it is scored only when some path sets it to `error`.
    const base: ReportedSeverity = configured === 'off' ? 'warn' : (configured ?? def);
    const violations = r.violations.flatMap((v) => {
      const sev = resolve(r.ruleId, v.filePath) ?? base;
      if (sev === 'off') return [];
      return [sev === base ? v : { ...v, severity: sev }];
    });
    const out: RuleResult = { ...r, violations };
    if (base !== def) out.severity = base;
    out.passed = r.kind === 'suggestion' ? violations.length === 0 : !violations.some((v) => violationSeverity(out, v) === 'error');
    return out;
  });
}

/** A check set to `warn` with no `error` finding left is not scored. */
export function isUnscoredWarn(r: RuleResult): boolean {
  return r.severity === 'warn' && r.passed;
}

/** Findings at `warn` severity. */
export function warnFindings(r: RuleResult): RuleViolation[] {
  return r.violations.filter((v) => violationSeverity(r, v) === 'warn');
}

/** Findings at `error` severity: the ones that fail `--fail-on error`. */
export function errorFindings(r: RuleResult): RuleViolation[] {
  return r.violations.filter((v) => violationSeverity(r, v) === 'error');
}
