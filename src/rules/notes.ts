import notes from './notes.json';

/** Human/agent-facing documentation for a rule: why it matters, what it detects, and examples. */
export interface RuleNote {
  why: string;
  detects: string;
  bad: string;
  good: string;
}

export const ruleNotes: Record<string, RuleNote> = notes;

export const DOCS_URL = 'https://cnkbekir.github.io/nuxt-ui-scan';

/** Docs page slug for a rule ID, e.g. A11Y_002 -> a11y-002. */
export const ruleSlug = (id: string): string => id.toLowerCase().replace(/_/g, '-');

export const ruleDocsUrl = (id: string): string => `${DOCS_URL}/rules/${ruleSlug(id)}`;
