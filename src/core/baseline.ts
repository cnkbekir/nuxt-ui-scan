import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AuditSummary } from '../types/result.js';
import type { RuleViolation } from '../types/rule.js';
import { violationSeverity } from './severity.js';

/**
 * A baseline records the findings a project already has, so CI can fail only on new ones.
 *
 * A finding is identified by `ruleId + project-relative path + evidence` (whitespace collapsed),
 * never by line number: an edit above a finding does not make it "new". Identical findings in one
 * file (e.g. two `<UButton />` without a label) share a fingerprint, so the baseline stores a count
 * and only occurrences beyond it are new.
 */
export const DEFAULT_BASELINE_FILE = '.nuxt-ui-scan-baseline.json';
const BASELINE_VERSION = 1;

export interface BaselineEntry {
  fingerprint: string;
  ruleId: string;
  file: string;
  /** How many identical findings the file had. */
  count: number;
  /** Shortened evidence, for people reading the baseline diff. Not used for matching. */
  evidence: string;
}

export interface Baseline {
  version: number;
  findings: BaselineEntry[];
}

export interface BaselineComparison {
  /** Findings not in the baseline. */
  newFindings: number;
  /** Findings the baseline already had. */
  knownFindings: number;
  /** Baseline findings that are gone; run --update-baseline to drop them. */
  resolvedFindings: number;
}

/** Project-relative POSIX path used in fingerprints. */
export function projectRelativePath(filePath: string, projectRoot: string): string {
  return path.relative(projectRoot, path.resolve(projectRoot, filePath)).split(path.sep).join('/');
}

export function normalizeEvidence(evidence: string): string {
  return evidence.replace(/\s+/g, ' ').trim();
}

/** Stable fingerprint of a finding; also SARIF `partialFingerprints`. */
export function fingerprint(ruleId: string, file: string, evidence: string): string {
  return createHash('sha256').update(`${ruleId}\0${file}\0${normalizeEvidence(evidence)}`).digest('hex').slice(0, 32);
}

export function violationFingerprint(ruleId: string, v: RuleViolation, projectRoot: string): string {
  return fingerprint(ruleId, projectRelativePath(v.filePath, projectRoot), v.evidence);
}

/** Builds a baseline from every finding (checks and suggestions) in the summary. */
export function createBaseline(summary: AuditSummary): Baseline {
  const byFp = new Map<string, BaselineEntry>();
  for (const r of summary.results) {
    for (const v of r.violations) {
      const file = projectRelativePath(v.filePath, summary.projectRoot);
      const fp = fingerprint(r.ruleId, file, v.evidence);
      const entry = byFp.get(fp);
      if (entry) entry.count++;
      else byFp.set(fp, { fingerprint: fp, ruleId: r.ruleId, file, count: 1, evidence: shorten(normalizeEvidence(v.evidence)) });
    }
  }
  // Sorted so the committed file only changes where findings change.
  const findings = [...byFp.values()].sort(
    (a, b) => cmp(a.file, b.file) || cmp(a.ruleId, b.ruleId) || cmp(a.fingerprint, b.fingerprint)
  );
  return { version: BASELINE_VERSION, findings };
}

export function serializeBaseline(baseline: Baseline): string {
  return `${JSON.stringify(baseline, null, 2)}\n`;
}

/** Reads a baseline file. Throws with a readable message when it is missing or malformed. */
export function readBaseline(file: string): Baseline {
  if (!fs.existsSync(file)) {
    throw new Error(`baseline file not found: ${file}. Create it with --update-baseline.`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf-8'));
  } catch {
    throw new Error(`could not parse baseline file ${file}.`);
  }
  const findings = (raw as Baseline | null)?.findings;
  if (!Array.isArray(findings)) throw new Error(`baseline file ${file} has no "findings" array.`);
  const version = (raw as Baseline).version;
  if (version !== BASELINE_VERSION) {
    throw new Error(`baseline file ${file} has version ${String(version)}; this nuxt-ui-scan reads version ${BASELINE_VERSION}. Recreate it with --update-baseline.`);
  }
  const valid = (f: BaselineEntry) => typeof f?.fingerprint === 'string' && Number.isInteger(f.count) && f.count > 0;
  if (!findings.every(valid)) throw new Error(`baseline file ${file} has malformed entries. Recreate it with --update-baseline.`);
  return { version, findings };
}

/**
 * Marks every violation in the summary `new` or `known` (in `v.baselineState`) and adds
 * `summary.baseline` with the counts. Within one fingerprint the first `count` occurrences are known.
 */
export function applyBaseline(summary: AuditSummary, baseline: Baseline): BaselineComparison {
  const remaining = new Map<string, number>();
  for (const f of baseline.findings) remaining.set(f.fingerprint, (remaining.get(f.fingerprint) ?? 0) + f.count);

  let newFindings = 0;
  let knownFindings = 0;
  for (const r of summary.results) {
    for (const v of r.violations) {
      const fp = violationFingerprint(r.ruleId, v, summary.projectRoot);
      const left = remaining.get(fp) ?? 0;
      if (left > 0) {
        remaining.set(fp, left - 1);
        v.baselineState = 'known';
        knownFindings++;
      } else {
        v.baselineState = 'new';
        newFindings++;
      }
    }
  }
  const resolvedFindings = [...remaining.values()].reduce((s, n) => s + n, 0);
  const comparison = { newFindings, knownFindings, resolvedFindings };
  summary.baseline = comparison;
  return comparison;
}

/**
 * New findings at `error` severity: the ones that fail a baseline run. Suggestions and anything the config
 * sets to `warn` never fail it.
 */
export function newCheckFindings(summary: AuditSummary): number {
  return summary.results.reduce(
    (s, r) => s + r.violations.filter((v) => v.baselineState === 'new' && violationSeverity(r, v) === 'error').length,
    0
  );
}

/** Code-point order: the same on every machine, unlike localeCompare. */
function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function shorten(s: string, n = 120): string {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}
