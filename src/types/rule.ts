import type { AuditContext } from './context.js';

export type Category = 'foundation' | 'interaction' | 'states' | 'accessibility' | 'forms' | 'production';
export type Confidence = 'high' | 'medium' | 'low';

/**
 * - `check`: a concrete, locatable defect. Affects the score.
 * - `suggestion`: an opinionated UX recommendation. Reported, never scored.
 */
export type RuleKind = 'check' | 'suggestion';

export interface RuleViolation {
  filePath: string;
  line?: number;
  column?: number;
  evidence: string;
  fixSuggestion: string;
  /** Set only when the scan ran against a baseline (`--baseline`): whether the baseline already had this finding. */
  baselineState?: 'new' | 'known';
  /** Set only when a path override in the config gives this finding a severity other than its rule's. */
  severity?: 'warn' | 'error';
}

export interface RuleResult {
  ruleId: string;
  passed: boolean;
  confidence: Confidence;
  violations: RuleViolation[];
  /** The rule did not apply to this project (e.g. no forms). Excluded from scoring. */
  notApplicable?: boolean;
  /** Filled in by the runner. */
  kind?: RuleKind;
  /**
   * Set only when the config gives the rule a severity other than its kind's default (checks `error`,
   * suggestions `warn`). A check at `warn` is not scored.
   */
  severity?: 'warn' | 'error';
}

export interface Rule {
  id: string;
  name: string;
  category: Category;
  kind: RuleKind;
  weight: number;
  description: string;
  framework?: 'nuxt' | 'vue-spa' | 'all';
  /** Lowest @nuxt/ui major version the rule applies to. Skipped when the project is on an older major. */
  minNuxtUi?: number;
  /**
   * Checks part of the app shell (app.vue, layout, error page, modules, head, CSS) that a Nuxt layer from
   * `extends` can provide. A failure is not reported when the project extends a layer that is not scanned.
   */
  layerProvidable?: boolean;
  check: (ctx: AuditContext) => Promise<RuleResult> | RuleResult;
}
