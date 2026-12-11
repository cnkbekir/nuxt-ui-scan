export type { Rule, RuleResult, RuleViolation, Category, Confidence, RuleKind } from './types/rule.js';
export type { AuditSummary, CategoryScore, Grade } from './types/result.js';
export type { AuditContext, ParsedFile, ScriptBlock, FrameworkType } from './types/context.js';
export { createContext, createContextFromFiles, buildContext } from './core/context.js';
export { parseFile, scanFiles } from './core/parser.js';
export { runAudit, selectRules } from './core/runner.js';
export { calculateScore, getGrade, CATEGORY_WEIGHTS } from './core/scoring.js';
export { computeFixes, applyFixes, applyEditsToContent } from './core/fixer.js';
export type { FixEdit, FileFixResult, ApplyFixesSummary } from './core/fixer.js';
export { rules } from './rules/index.js';
export { reportSARIF, reportGitHubAnnotations } from './reporters/sarif.js';
export { ruleNotes, ruleDocsUrl, ruleSlug, DOCS_URL } from './rules/notes.js';
export type { RuleNote } from './rules/notes.js';
export {
  applyBaseline,
  createBaseline,
  fingerprint,
  readBaseline,
  serializeBaseline,
  DEFAULT_BASELINE_FILE,
} from './core/baseline.js';
export type { Baseline, BaselineEntry, BaselineComparison } from './core/baseline.js';
export {
  applyRuleConfig,
  violationSeverity,
  errorFindings,
  warnFindings,
  defaultSeverity,
} from './core/severity.js';
export type { Severity, RuleOverride, RuleConfig } from './core/severity.js';
export { loadConfig, parseConfig } from './core/config.js';
export type { ScanConfig } from './core/config.js';
export { createMcpServer } from './mcp/server.js';
