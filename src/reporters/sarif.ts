import path from 'node:path';
import { violationFingerprint } from '../core/baseline.js';
import { violationSeverity } from '../core/severity.js';
import type { AuditSummary } from '../types/result.js';
import type { Rule, RuleKind, RuleResult, RuleViolation } from '../types/rule.js';

const INFORMATION_URI = 'https://github.com/cnkbekir/nuxt-ui-scan';
const DOCS_URI = 'https://cnkbekir.github.io/nuxt-ui-scan';

/** Per-rule docs page, e.g. STATES_002 -> /rules/states-002. */
export function ruleHelpUri(id: string): string {
  return `${DOCS_URI}/rules/${id.toLowerCase().replace(/_/g, '-')}`;
}

export interface LocationOptions {
  /**
   * Directory that file paths are made relative to. Code scanning resolves SARIF paths
   * against the repository root, so the CLI passes the working directory (the checkout in CI).
   * Defaults to the project root.
   */
  baseDir?: string;
}

/** Repo-relative POSIX path for a violation; falls back to the project root when outside baseDir. */
export function relativeUri(filePath: string, summary: AuditSummary, baseDir = summary.projectRoot): string {
  const abs = path.isAbsolute(filePath) ? filePath : path.join(summary.projectRoot, filePath);
  let rel = path.relative(baseDir, abs);
  if (rel.startsWith('..') || path.isAbsolute(rel)) rel = path.relative(summary.projectRoot, abs);
  return rel.split(path.sep).join('/');
}

function level(kind: RuleKind | undefined): 'warning' | 'note' {
  return kind === 'suggestion' ? 'note' : 'warning';
}

/** `error` findings (failed checks by default) are SARIF warnings; `warn` ones (suggestions by default) notes. */
function findingLevel(r: RuleResult, v: RuleViolation, kind: RuleKind | undefined): 'warning' | 'note' {
  return violationSeverity({ kind, severity: r.severity }, v) === 'error' ? 'warning' : 'note';
}

function message(v: RuleViolation): string {
  return v.fixSuggestion ? `${v.fixSuggestion}\n\nFound: ${v.evidence}` : v.evidence;
}

/** SARIF 2.1.0 log for GitHub code scanning and other SARIF viewers. */
export function reportSARIF(summary: AuditSummary, rules: Rule[], version: string, options: LocationOptions = {}): string {
  const ruleById = new Map(rules.map((r) => [r.id, r]));
  const usedIds = [...new Set(summary.results.filter((r) => r.violations.length > 0).map((r) => r.ruleId))];
  const ruleIndex = new Map(usedIds.map((id, i) => [id, i]));

  const sarifRules = usedIds.map((id) => {
    const rule = ruleById.get(id);
    return {
      id,
      name: rule?.name.replace(/[^A-Za-z0-9]+/g, '') || id,
      shortDescription: { text: rule?.name ?? id },
      fullDescription: { text: rule?.description ?? id },
      helpUri: ruleHelpUri(id),
      defaultConfiguration: { level: level(rule?.kind) },
      properties: { tags: ['ui', 'ux', rule?.category ?? 'other', rule?.kind ?? 'check'] },
    };
  });

  // Identical findings share a baseline fingerprint; code scanning would merge them into one alert,
  // so the SARIF fingerprint adds the occurrence number.
  const seen = new Map<string, number>();
  const partialFingerprint = (ruleId: string, v: RuleViolation) => {
    const fp = violationFingerprint(ruleId, v, summary.projectRoot);
    const n = (seen.get(fp) ?? 0) + 1;
    seen.set(fp, n);
    return `${fp}:${n}`;
  };

  const results = summary.results.flatMap((r) => {
    const kind = r.kind ?? ruleById.get(r.ruleId)?.kind;
    return r.violations.map((v) => ({
      ruleId: r.ruleId,
      ruleIndex: ruleIndex.get(r.ruleId),
      level: findingLevel(r, v, kind),
      message: { text: message(v) },
      locations: [
        {
          physicalLocation: {
            artifactLocation: { uri: relativeUri(v.filePath, summary, options.baseDir), uriBaseId: '%SRCROOT%' },
            // Project-level findings have no line; code scanning needs a region, so point at the top of the file.
            region: { startLine: v.line ?? 1, ...(v.column ? { startColumn: v.column } : {}) },
          },
        },
      ],
      // Same fingerprint as the baseline: code scanning uses it to track an alert across line moves.
      partialFingerprints: { 'nuxtUiScan/v1': partialFingerprint(r.ruleId, v) },
      ...(v.baselineState ? { baselineState: v.baselineState === 'new' ? 'new' : 'unchanged' } : {}),
      properties: { confidence: r.confidence },
    }));
  });

  const log = {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: { driver: { name: 'nuxt-ui-scan', version, semanticVersion: version, informationUri: INFORMATION_URI, rules: sarifRules } },
        results,
        properties: {
          score: summary.totalScore,
          grade: summary.grade,
          framework: summary.framework,
          ...(summary.baseline ? { baseline: summary.baseline } : {}),
        },
      },
    ],
  };
  return JSON.stringify(log, null, 2);
}

/** `%`, CR and LF must be escaped in workflow command data; `,` and `:` too in properties. */
function escapeData(s: string): string {
  return s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
}
function escapeProperty(s: string): string {
  return escapeData(s).replace(/:/g, '%3A').replace(/,/g, '%2C');
}

/**
 * GitHub Actions workflow commands that show findings inline on the pull request diff.
 * After a baseline run only new findings are annotated: the known ones are already accepted.
 */
export function reportGitHubAnnotations(summary: AuditSummary, rules: Rule[], options: LocationOptions = {}): string {
  const ruleById = new Map(rules.map((r) => [r.id, r]));
  const lines: string[] = [];
  // GitHub shows only the first 10 warnings of a step on the diff: heaviest checks first.
  const ordered = [...summary.results].sort((a, b) => (ruleById.get(b.ruleId)?.weight ?? 0) - (ruleById.get(a.ruleId)?.weight ?? 0));
  for (const r of ordered) {
    const rule = ruleById.get(r.ruleId);
    const kind = r.kind ?? rule?.kind;
    for (const v of r.violations) {
      if (v.baselineState === 'known') continue;
      const props = [`file=${escapeProperty(relativeUri(v.filePath, summary, options.baseDir))}`];
      if (v.line) props.push(`line=${v.line}`);
      if (v.line && v.column) props.push(`col=${v.column}`);
      props.push(`title=${escapeProperty(`${r.ruleId} ${rule?.name ?? ''}`.trim())}`);
      const command = findingLevel(r, v, kind) === 'warning' ? 'warning' : 'notice';
      lines.push(`::${command} ${props.join(',')}::${escapeData(message(v))}`);
    }
  }
  return lines.join('\n');
}
