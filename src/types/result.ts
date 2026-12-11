import type { Category, RuleResult } from './rule.js';

export interface CategoryScore {
  category: Category;
  /** Earned weight of applicable checks. */
  score: number;
  /** Total weight of applicable checks. */
  maxScore: number;
  /** Category contribution to the 0–100 total. */
  normalizedScore: number;
  /** Maximum possible contribution of this category after re-weighting. */
  maxNormalizedScore: number;
  passedRules: number;
  totalRules: number;
  /** False when no check in this category applied to the project. */
  applicable: boolean;
}

export type Grade = 'A' | 'B' | 'C' | 'D' | 'F';

export interface AuditSummary {
  totalScore: number;
  grade: Grade;
  categoryScores: CategoryScore[];
  results: RuleResult[];
  projectRoot: string;
  framework: string;
  filesScanned: number;
  timestamp: string;
  warnings: string[];
  /** Set only when the scan ran against a baseline (`--baseline`). */
  baseline?: {
    newFindings: number;
    knownFindings: number;
    resolvedFindings: number;
  };
}
