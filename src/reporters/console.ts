import path from 'node:path';
import * as p from '@clack/prompts';
import pc from 'picocolors';
import type { AuditSummary } from '../types/result.js';
import type { Rule, RuleResult } from '../types/rule.js';
import { errorFindings, violationSeverity, warnFindings } from '../core/severity.js';

export interface ConsoleReportOptions {
  /** Show every violation and suggestion detail instead of a capped preview. */
  verbose?: boolean;
}

const PREVIEW_LIMIT = 3;

export function reportConsole(summary: AuditSummary, rules: Rule[], options: ConsoleReportOptions = {}): void {
  const ruleById = new Map(rules.map((r) => [r.id, r]));
  const rel = (file: string) => (path.isAbsolute(file) ? path.relative(summary.projectRoot, file) || file : file);

  p.log.info(`📁 ${pc.dim(summary.projectRoot)}  ·  ${summary.filesScanned} files  ·  ${summary.framework}`);

  // Category breakdown
  const lines = summary.categoryScores.map((cs) => {
    const label = cs.category.charAt(0).toUpperCase() + cs.category.slice(1);
    if (!cs.applicable) return `  ${label.padEnd(14)} ${pc.dim('n/a — no applicable checks')}`;
    const pct = cs.maxNormalizedScore > 0 ? Math.round((cs.normalizedScore / cs.maxNormalizedScore) * 100) : 100;
    const color = pct >= 80 ? pc.green : pct >= 60 ? pc.yellow : pc.red;
    return `  ${label.padEnd(14)} ${renderBar(pct)} ${color(`${pct}%`.padStart(4))}  ${pc.dim(`${cs.passedRules}/${cs.totalRules} checks`)}`;
  });
  p.log.step(`${pc.bold('Categories')}\n${lines.join('\n')}`);

  // Split by severity: `error` findings fail, `warn` ones (suggestions, and checks the config relaxes) don't.
  const only = (pick: (r: RuleResult) => RuleResult['violations']) => (r: RuleResult) => ({ ...r, violations: pick(r) });
  const failedChecks = summary.results.map(only(errorFindings)).filter((r) => r.violations.length > 0);
  const warnedChecks = summary.results.filter((r) => r.kind !== 'suggestion').map(only(warnFindings)).filter((r) => r.violations.length > 0);
  const suggestions = summary.results.filter((r) => r.kind === 'suggestion').map(only(warnFindings)).filter((r) => r.violations.length > 0);

  if (failedChecks.length > 0) {
    const issueCount = failedChecks.reduce((s, r) => s + r.violations.length, 0);
    const blocks = failedChecks.map((r) => renderResult(r, ruleById.get(r.ruleId), rel, options.verbose));
    p.log.error(`${pc.bold(pc.red(`${failedChecks.length} check(s) failed · ${issueCount} issue(s)`))}\n\n${blocks.join('\n\n')}`);
  } else {
    p.log.success(pc.green('All applicable checks passed.'));
  }

  if (warnedChecks.length > 0) {
    const blocks = warnedChecks.map((r) => renderResult(r, ruleById.get(r.ruleId), rel, options.verbose, pc.yellow('!')));
    p.log.warn(`${pc.bold(pc.yellow(`${warnedChecks.length} check(s) with warn findings`))} ${pc.dim('(set in config; they do not lower the score)')}\n\n${blocks.join('\n\n')}`);
  }

  if (suggestions.length > 0) {
    const body = suggestions
      .map((r) => {
        const rule = ruleById.get(r.ruleId);
        if (options.verbose) return renderResult(r, rule, rel, true);
        const first = r.violations[0];
        const count = r.violations.length > 1 ? pc.dim(` (${r.violations.length})`) : '';
        return `  ${pc.cyan('•')} ${pc.bold(r.ruleId)} ${rule?.name ?? ''}${count}\n    ${pc.dim(first?.fixSuggestion ?? '')}`;
      })
      .join('\n');
    p.log.info(`${pc.bold(pc.cyan(`💡 ${suggestions.length} suggestion(s)`))} ${pc.dim('(not scored)')}\n${body}`);
  }

  for (const w of summary.warnings) p.log.warn(pc.yellow(w));

  if (summary.baseline) {
    const { newFindings, knownFindings, resolvedFindings } = summary.baseline;
    const resolved = resolvedFindings > 0 ? pc.dim(`  ·  ${resolvedFindings} fixed (run --update-baseline to drop them)`) : '';
    const text = `Baseline: ${pc.bold(String(newFindings))} new, ${knownFindings} known${resolved}`;
    if (newFindings > 0) p.log.warn(`${pc.yellow(text)}
${renderNew(summary, ruleById, rel)}`);
    else p.log.success(text);
  }

  const gradeColor = summary.grade === 'A' ? pc.green : summary.grade === 'B' ? pc.cyan : summary.grade === 'C' ? pc.yellow : pc.red;
  const hint = !options.verbose && (failedChecks.some((r) => r.violations.length > PREVIEW_LIMIT) || suggestions.length > 0)
    ? pc.dim('  ·  --verbose for all details, --prompt for an AI fix plan')
    : '';
  p.outro(`Score: ${pc.bold(String(summary.totalScore))}/100 — Grade ${gradeColor(pc.bold(summary.grade))}${hint}`);
}

function renderResult(r: RuleResult, rule: Rule | undefined, rel: (f: string) => string, verbose?: boolean, mark = pc.red('✗')): string {
  const header = `  ${mark} ${pc.bold(r.ruleId)} ${rule?.name ?? ''} ${pc.dim(`(${r.violations.length})`)}`;
  const shown = verbose ? r.violations : r.violations.slice(0, PREVIEW_LIMIT);
  const body = shown.map((v) => {
    const loc = v.line ? `:${v.line}` : '';
    return `    ${pc.dim(`${rel(v.filePath)}${loc}`)}  ${truncate(v.evidence, 90)}`;
  });
  const sameFix = r.violations.every((v) => v.fixSuggestion === r.violations[0]?.fixSuggestion);
  if (r.violations.length > shown.length) body.push(pc.dim(`    … +${r.violations.length - shown.length} more`));
  if (sameFix && r.violations[0]) body.push(`    ${pc.cyan('→')} ${r.violations[0].fixSuggestion}`);
  else body.push(...shown.map((v) => `    ${pc.cyan('→')} ${v.fixSuggestion}`));
  return [header, ...body].join('\n');
}

function renderNew(summary: AuditSummary, ruleById: Map<string, Rule>, rel: (f: string) => string): string {
  return summary.results
    .flatMap((r) =>
      r.violations
        .filter((v) => v.baselineState === 'new')
        .map((v) => {
          const mark = violationSeverity(r, v) === 'error' ? pc.red('✗') : pc.yellow('!');
          const loc = `${rel(v.filePath)}${v.line ? `:${v.line}` : ''}`;
          return `  ${mark} ${pc.bold(r.ruleId)} ${ruleById.get(r.ruleId)?.name ?? ''}  ${pc.dim(loc)}`;
        })
    )
    .join('\n');
}

function truncate(s: string, n: number): string {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

function renderBar(pct: number): string {
  const total = 16;
  const filled = Math.round((pct / 100) * total);
  return `${'█'.repeat(filled)}${pc.dim('░'.repeat(total - filled))}`;
}
