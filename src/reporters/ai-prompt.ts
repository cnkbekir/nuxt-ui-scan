import path from 'node:path';
import type { AuditSummary } from '../types/result.js';
import type { Rule, RuleResult } from '../types/rule.js';
import { ruleDocsUrl, ruleNotes } from '../rules/notes.js';
import { errorFindings, warnFindings } from '../core/severity.js';

export function generateAIPrompt(summary: AuditSummary, rules: Rule[]): string {
  const ruleById = new Map(rules.map((r) => [r.id, r]));
  const rel = (file: string) => (path.isAbsolute(file) ? path.relative(summary.projectRoot, file) || file : file);
  const lines: string[] = [];

  // `error` findings are required; `warn` ones (suggestions, and checks the config relaxes) are optional.
  const checks = summary.results.map((r) => ({ ...r, violations: errorFindings(r) })).filter((r) => r.violations.length > 0);
  const suggestions = summary.results.map((r) => ({ ...r, violations: warnFindings(r) })).filter((r) => r.violations.length > 0);

  lines.push('# Nuxt UI Scan — Remediation Plan', '');
  lines.push(`Project: \`${summary.projectRoot}\` (${summary.framework})`);
  lines.push(`Score: ${summary.totalScore}/100 (grade ${summary.grade})`, '');

  if (checks.length === 0 && suggestions.length === 0) {
    lines.push('No issues found. ✅');
    return lines.join('\n');
  }

  lines.push(
    'You are fixing UI/UX issues in a project that uses Nuxt UI (https://ui.nuxt.com).',
    'Rules:',
    '- Fix the **Required fixes** first, file by file. Keep changes minimal and idiomatic to Nuxt UI (prefer its components and props over custom markup).',
    '- Do not change behavior beyond what each fix needs. Do not add dependencies unless the fix says so.',
    '- After fixing, run `npx nuxt-ui-scan` and confirm the issues are gone.',
    ''
  );

  if (checks.length > 0) {
    lines.push('## Required fixes', '');
    for (const r of checks) lines.push(...renderSection(r, ruleById.get(r.ruleId), rel));
  }

  if (suggestions.length > 0) {
    lines.push('## Optional improvements', '', 'Apply only if they fit the product; these do not affect the score.', '');
    for (const r of suggestions) lines.push(...renderSection(r, ruleById.get(r.ruleId), rel));
  }

  return lines.join('\n');
}

function renderSection(r: RuleResult, rule: Rule | undefined, rel: (f: string) => string): string[] {
  const out: string[] = [];
  out.push(`### ${r.ruleId} — ${rule?.name ?? r.ruleId}`);
  if (rule?.description) out.push('', rule.description);
  if (ruleNotes[r.ruleId]) out.push(`Docs: ${ruleDocsUrl(r.ruleId)}`);
  out.push('');
  for (const v of r.violations) {
    const loc = v.line ? `:${v.line}` : '';
    out.push(`- \`${rel(v.filePath)}${loc}\` — \`${v.evidence.replace(/`/g, "'")}\``);
    out.push(`  - Fix: ${v.fixSuggestion}`);
  }
  out.push('');
  return out;
}
