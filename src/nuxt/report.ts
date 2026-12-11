import path from 'node:path';
import pc from 'picocolors';
import type { AuditSummary } from '../types/result.js';
import type { Rule, RuleViolation } from '../types/rule.js';
import { errorFindings } from '../core/severity.js';

/** New findings listed in full after a save. The rest is counted, so one bad change cannot flood the terminal. */
const CHANGE_LIMIT = 10;

interface Finding {
  rule: string;
  violation: RuleViolation;
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

const score = (summary: AuditSummary): string => `UI score ${summary.totalScore}/100 (${summary.grade})`;

function relative(summary: AuditSummary, filePath: string): string {
  const rel = path.isAbsolute(filePath) ? path.relative(summary.projectRoot, filePath) : filePath;
  return rel.split(path.sep).join('/');
}

const location = (summary: AuditSummary, v: RuleViolation): string => `${relative(summary, v.filePath)}${v.line ? `:${v.line}` : ''}`;

/**
 * Rules with `error` findings (failed checks, and suggestions the config sets to `error`), keeping only those:
 * `warn` findings are not shown.
 */
const failedChecks = (summary: AuditSummary) =>
  summary.results.map((r) => ({ ...r, violations: errorFindings(r) })).filter((r) => r.violations.length > 0);

/** The failing checks' findings, by file, in the order the rules ran. */
function byFile(summary: AuditSummary): Map<string, Finding[]> {
  const files = new Map<string, Finding[]>();
  for (const result of failedChecks(summary)) {
    for (const violation of result.violations) {
      const file = relative(summary, violation.filePath);
      const list = files.get(file);
      if (list) list.push({ rule: result.ruleId, violation });
      else files.set(file, [{ rule: result.ruleId, violation }]);
    }
  }
  return files;
}

/** Line numbers are left out: an edit higher up in the file moves them without changing the finding. */
const identity = (f: Finding): string => `${f.rule}\n${f.violation.evidence}`;

/**
 * The findings a file has now and did not have before, and the number it had before and lost. A finding whose
 * evidence changed (the flagged tag was edited, not fixed) pairs off with a lost one of the same rule: it is
 * neither new nor fixed.
 */
function compare(was: Finding[] = [], now: Finding[] = []): { added: Finding[]; fixed: number } {
  const old = new Map<string, number>();
  for (const f of was) old.set(identity(f), (old.get(identity(f)) ?? 0) + 1);
  const unmatched = now.filter((f) => {
    const count = old.get(identity(f)) ?? 0;
    if (count > 0) old.set(identity(f), count - 1);
    return count === 0;
  });

  const lost = new Map<string, number>();
  for (const [id, count] of old) {
    const rule = id.slice(0, id.indexOf('\n'));
    lost.set(rule, (lost.get(rule) ?? 0) + count);
  }
  const added = unmatched.filter((f) => {
    const count = lost.get(f.rule) ?? 0;
    if (count > 0) lost.set(f.rule, count - 1);
    return count === 0;
  });
  let fixed = 0;
  for (const count of lost.values()) fixed += count;
  return { added, fixed };
}

/** Printed once when the dev server starts: the score and one line for each failing check. */
export function startReport(summary: AuditSummary, rules: Rule[]): string {
  const failed = failedChecks(summary);
  if (failed.length === 0) return `${score(summary)}: all checks pass`;

  const names = new Map(rules.map((r) => [r.id, r.name]));
  const width = Math.max(...failed.map((r) => r.ruleId.length));
  const lines = failed.map((r) => {
    const first = r.violations[0];
    const where = first ? `  ${pc.dim(location(summary, first))}` : '';
    const more = r.violations.length > 1 ? pc.dim(` +${r.violations.length - 1} more`) : '';
    return `  ${pc.bold(r.ruleId.padEnd(width))}  ${names.get(r.ruleId) ?? ''}${where}${more}`;
  });
  return [
    `${score(summary)}: ${plural(failed.length, 'check fails', 'checks fail')}`,
    ...lines,
    pc.dim('  Full report: npx nuxt-ui-scan'),
  ].join('\n');
}

/**
 * Printed after a save: the findings the change added, with the fix for each, and the number it fixed in each
 * file. Returns nothing when the save changed neither a finding nor the score, so an ordinary edit stays silent.
 */
export function changeReport(before: AuditSummary, after: AuditSummary, rules: Rule[]): string | undefined {
  const was = byFile(before);
  const now = byFile(after);
  const names = new Map(rules.map((r) => [r.id, r.name]));
  const lines: string[] = [];
  let shown = 0;
  let hidden = 0;
  for (const file of [...new Set([...was.keys(), ...now.keys()])].sort()) {
    const left = now.get(file)?.length ?? 0;
    const { added, fixed } = compare(was.get(file), now.get(file));
    for (const { rule, violation } of added) {
      if (shown === CHANGE_LIMIT) {
        hidden++;
        continue;
      }
      shown++;
      lines.push(`  ${location(after, violation)}  ${pc.bold(rule)} ${names.get(rule) ?? ''}`, pc.dim(`    → ${violation.fixSuggestion}`));
    }
    // After the new findings, so that "left" reads as the file's total with them counted in.
    if (fixed > 0) lines.push(`  ${pc.green('✓')} ${file}: ${fixed} fixed, ${left === 0 ? 'none' : left} left`);
  }
  if (lines.length === 0 && before.totalScore === after.totalScore) return undefined;

  if (hidden > 0) lines.push(pc.dim(`  +${hidden} more, full report: npx nuxt-ui-scan`));
  const moved = before.totalScore === after.totalScore ? '' : `, was ${before.totalScore}`;
  return [`${score(after)}${moved}`, ...lines].join('\n');
}
