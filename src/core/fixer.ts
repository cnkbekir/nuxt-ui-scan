import fs from 'node:fs';
import type { CallExpression } from '@babel/types';
import type { AuditContext, ParsedFile } from '../types/context.js';
import { calleeName, getScriptAst, walkAst } from './script.js';
import { elementLine, findElements, getProp, isTag, normalizeTag, templateFiles } from './template.js';
import { isNonProductionFile } from '../rules/helpers.js';
import { detectInputTypeHint } from '../rules/forms/input-types-present.js';
import { findBareVModel, OVERLAY_V_MODEL_TAGS } from '../rules/interaction/overlay-v-model-open.js';
import { RAW_COLOR_MAP, semanticUiColorRule } from '../rules/production/semantic-ui-color.js';
import { overlayVModelOpenRule } from '../rules/interaction/overlay-v-model-open.js';
import { inputTypesPresentRule } from '../rules/forms/input-types-present.js';
import { noConsoleLogsRule } from '../rules/production/no-console-logs.js';
import { selectRules } from './runner.js';
import { applyRuleConfig, type RuleConfig } from './severity.js';
import type { Rule, RuleResult } from '../types/rule.js';

/** Rules with an auto-fix. */
const FIXABLE_RULES: Rule[] = [overlayVModelOpenRule, semanticUiColorRule, inputTypesPresentRule, noConsoleLogsRule];

/**
 * Where each fixable rule reports a violation (`filePath:line`). The fixer only edits those places, so every
 * exemption a rule has (Nitro server logs, logging helpers, registered theme colors, framework and Nuxt UI version
 * gating, --ignore) applies to its fix too, and the two cannot drift apart.
 */
function reportedLocations(ctx: AuditContext, ignoreRules: string[], ruleConfig?: RuleConfig): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const rule of selectRules(ctx, FIXABLE_RULES, ignoreRules)) {
    let res: RuleResult;
    try {
      res = rule.check(ctx) as RuleResult;
    } catch {
      continue; // a crashing rule fixes nothing
    }
    if (!res || typeof (res as any).then === 'function' || res.notApplicable) continue;
    // Paths where the config turns the rule off are not fixed either.
    [res] = applyRuleConfig([{ ...res, ruleId: rule.id, kind: rule.kind }], ruleConfig, ctx.root) as [RuleResult];
    out.set(rule.id, new Set(res.violations.map((v) => `${v.filePath}:${v.line ?? ''}`)));
  }
  return out;
}

export interface FixEdit {
  start: number;
  end: number;
  replacement: string;
  ruleId: string;
  line: number;
  description: string;
}

export interface FileFixResult {
  filePath: string;
  relativePath: string;
  content: string;
  edits: FixEdit[];
}

export interface ApplyFixesSummary {
  filesChanged: number;
  fixesApplied: number;
  details: FileFixResult[];
}

const DEBUG_CALLS = new Set(['console.log', 'console.debug', 'console.trace', 'console.dir', 'console.table']);

function collectTemplateEdits(file: ParsedFile & { templateAst: NonNullable<ParsedFile['templateAst']> }, ignoreSet: Set<string>): FixEdit[] {
  const edits: FixEdit[] = [];

  if (!ignoreSet.has('INTERACTION_006')) {
    for (const { el } of findElements(file.templateAst, (e) => isTag(e, ...OVERLAY_V_MODEL_TAGS))) {
      const bare = findBareVModel(el.props);
      if (!bare) continue;
      const start = bare.loc.start.offset;
      if (file.content.slice(start, start + 7) !== 'v-model') continue;
      edits.push({
        start,
        end: start + 7,
        replacement: 'v-model:open',
        ruleId: 'INTERACTION_006',
        line: elementLine(el),
        description: `v-model → v-model:open on <${el.tag}>`,
      });
    }
  }

  if (!ignoreSet.has('PRODUCTION_006')) {
    for (const { el } of findElements(file.templateAst, (e) => /^U[A-Z]/.test(normalizeTag(e.tag)))) {
      const prop = getProp(el, 'color');
      if (!prop || prop.kind !== 'static') continue;
      const mapped = RAW_COLOR_MAP[(prop.value ?? '').trim().toLowerCase()];
      if (!mapped) continue;
      edits.push({
        start: prop.node.loc.start.offset,
        end: prop.node.loc.end.offset,
        replacement: `color="${mapped}"`,
        ruleId: 'PRODUCTION_006',
        line: elementLine(el),
        description: `color="${prop.value}" → color="${mapped}"`,
      });
    }
  }

  if (!ignoreSet.has('FORMS_003')) {
    for (const { el, ancestors } of findElements(file.templateAst, (e) => isTag(e, 'UInput', 'input'))) {
      const hintType = detectInputTypeHint(el, ancestors);
      if (!hintType) continue;
      const typeProp = getProp(el, 'type');
      if (typeProp?.kind === 'static') {
        edits.push({
          start: typeProp.node.loc.start.offset,
          end: typeProp.node.loc.end.offset,
          replacement: `type="${hintType}"`,
          ruleId: 'FORMS_003',
          line: elementLine(el),
          description: `type="text" → type="${hintType}"`,
        });
      } else {
        const insertAt = el.loc.start.offset + 1 + el.tag.length;
        edits.push({
          start: insertAt,
          end: insertAt,
          replacement: ` type="${hintType}"`,
          ruleId: 'FORMS_003',
          line: elementLine(el),
          description: `add type="${hintType}" on <${el.tag}>`,
        });
      }
    }
  }

  return edits;
}

function collectConsoleRemovalEdits(file: ParsedFile): FixEdit[] {
  if (isNonProductionFile(file.relativePath)) return [];
  const edits: FixEdit[] = [];

  for (const block of file.scripts) {
    const ast = getScriptAst(block);
    if (!ast) continue;

    walkAst(ast, (node) => {
      if (node.type !== 'ExpressionStatement') return;
      const expr = node.expression;
      if (expr.type !== 'CallExpression' && expr.type !== 'OptionalCallExpression') return;
      const name = calleeName(expr as CallExpression);
      if (!name || !DEBUG_CALLS.has(name)) return;
      if (node.start == null || node.end == null) return;

      const absStart = block.startOffset + node.start;
      const absEnd = block.startOffset + node.end;

      const prevNewline = file.content.lastIndexOf('\n', absStart - 1);
      const lineStart = prevNewline === -1 ? 0 : prevNewline + 1;
      const leading = file.content.slice(lineStart, absStart);
      if (!/^[ \t]*$/.test(leading)) return;

      let lineEnd = absEnd;
      if (file.content[lineEnd] === ';') lineEnd++;
      while (file.content[lineEnd] === ' ' || file.content[lineEnd] === '\t') lineEnd++;
      if (file.content[lineEnd] === '\r' && file.content[lineEnd + 1] === '\n') lineEnd += 2;
      else if (file.content[lineEnd] === '\n') lineEnd += 1;
      else if (lineEnd !== file.content.length) return;

      edits.push({
        start: lineStart,
        end: lineEnd,
        replacement: '',
        ruleId: 'PRODUCTION_001',
        line: node.loc?.start.line ?? 1,
        description: `remove ${name}()`,
      });
    });
  }

  return edits;
}

/**
 * Computes safe, non-overlapping AST-based edits for fixable rules.
 */
export function computeFixes(ctx: AuditContext, ignoreRules: string[] = [], ruleConfig?: RuleConfig): FileFixResult[] {
  const ignoreSet = new Set(ignoreRules);
  // v-model:open and semantic colors are Nuxt UI v3+ APIs: rewriting a v2 project would break it.
  if (ctx.nuxtUiMajor !== undefined && ctx.nuxtUiMajor < 3) {
    ignoreSet.add('INTERACTION_006');
    ignoreSet.add('PRODUCTION_006');
  }
  const byFile = new Map<string, FileFixResult>();
  const reported = reportedLocations(ctx, [...ignoreSet], ruleConfig);
  for (const id of ['INTERACTION_006', 'PRODUCTION_006', 'FORMS_003', 'PRODUCTION_001']) if (!reported.has(id)) ignoreSet.add(id);

  const addEdits = (file: ParsedFile, candidates: FixEdit[]) => {
    const newEdits = candidates.filter((e) => reported.get(e.ruleId)?.has(`${file.filePath}:${e.line}`));
    if (newEdits.length === 0) return;
    let entry = byFile.get(file.filePath);
    if (!entry) {
      entry = { filePath: file.filePath, relativePath: file.relativePath, content: file.content, edits: [] };
      byFile.set(file.filePath, entry);
    }
    entry.edits.push(...newEdits);
  };

  for (const file of templateFiles(ctx.vueFiles)) {
    addEdits(file, collectTemplateEdits(file, ignoreSet));
  }

  if (!ignoreSet.has('PRODUCTION_001')) {
    for (const file of [...ctx.vueFiles, ...ctx.tsFiles]) {
      addEdits(file, collectConsoleRemovalEdits(file));
    }
  }

  const results: FileFixResult[] = [];
  for (const entry of byFile.values()) {
    // Keep non-overlapping edits sorted ascending by start offset.
    const sorted = [...entry.edits].sort((a, b) => a.start - b.start || a.end - b.end);
    const nonOverlapping: FixEdit[] = [];
    let cursor = -1;
    for (const edit of sorted) {
      if (edit.start < cursor) continue;
      nonOverlapping.push(edit);
      cursor = edit.end;
    }
    if (nonOverlapping.length > 0) {
      results.push({ ...entry, edits: nonOverlapping });
    }
  }

  return results.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
}

/** Applies a set of FileFixResult edits to text. */
export function applyEditsToContent(content: string, edits: FixEdit[]): string {
  const descending = [...edits].sort((a, b) => b.start - a.start || b.end - a.end);
  let out = content;
  let lastStart = Infinity;
  for (const edit of descending) {
    if (edit.end > lastStart) continue;
    out = out.slice(0, edit.start) + edit.replacement + out.slice(edit.end);
    lastStart = edit.start;
  }
  return out;
}

/**
 * Applies computed fixes to disk (or previews them when `dryRun` is true).
 */
export function applyFixes(fixes: FileFixResult[], dryRun = false): ApplyFixesSummary {
  let filesChanged = 0;
  let fixesApplied = 0;

  for (const file of fixes) {
    if (file.edits.length === 0) continue;
    const updated = applyEditsToContent(file.content, file.edits);
    if (updated === file.content) continue;
    filesChanged++;
    fixesApplied += file.edits.length;
    if (!dryRun) {
      fs.writeFileSync(file.filePath, updated, 'utf-8');
    }
  }

  return { filesChanged, fixesApplied, details: fixes };
}
