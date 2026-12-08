import { parse, type ParserPlugin } from '@babel/parser';
import type { CallExpression, File as BabelFile, Node } from '@babel/types';
import type { ParsedFile, ScriptBlock } from '../types/context.js';

const SKIP_KEYS = new Set(['loc', 'start', 'end', 'leadingComments', 'trailingComments', 'innerComments', 'extra', 'range']);

/** Parses (and caches) the Babel AST of a script block. Returns null on failure. */
export function getScriptAst(block: ScriptBlock): BabelFile | null {
  if (block.ast !== undefined) return block.ast;
  const plugins: ParserPlugin[] = [];
  if (block.lang === 'ts' || block.lang === 'tsx') plugins.push('typescript');
  if (block.lang === 'tsx' || block.lang === 'jsx') plugins.push('jsx');
  plugins.push('decorators-legacy', 'topLevelAwait' as ParserPlugin);
  try {
    block.ast = parse(block.content, {
      sourceType: 'module',
      startLine: block.startLine,
      errorRecovery: true,
      allowReturnOutsideFunction: true,
      allowAwaitOutsideFunction: true,
      plugins,
    });
  } catch {
    block.ast = null;
  }
  return block.ast;
}

export type NodeVisitor = (node: Node, ancestors: Node[]) => void;

/** Depth-first walk over every Babel node. */
export function walkAst(root: Node, visit: NodeVisitor): void {
  const stack: Array<{ node: Node; ancestors: Node[] }> = [{ node: root, ancestors: [] }];
  while (stack.length > 0) {
    const { node, ancestors } = stack.pop()!;
    visit(node, ancestors);
    const childAncestors = [...ancestors, node];
    const keys = Object.keys(node);
    for (let k = keys.length - 1; k >= 0; k--) {
      const key = keys[k];
      if (SKIP_KEYS.has(key)) continue;
      const value = (node as any)[key];
      if (Array.isArray(value)) {
        for (let i = value.length - 1; i >= 0; i--) {
          const v = value[i];
          if (v && typeof v.type === 'string') stack.push({ node: v, ancestors: childAncestors });
        }
      } else if (value && typeof value.type === 'string') {
        stack.push({ node: value, ancestors: childAncestors });
      }
    }
  }
}

/** `foo` -> "foo", `a.b` -> "a.b", `a.b.c` -> "a.b.c". Undefined for computed callees. */
export function calleeName(call: CallExpression): string | undefined {
  return memberName(call.callee as Node);
}

export function memberName(node: Node): string | undefined {
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'MemberExpression' || node.type === 'OptionalMemberExpression') {
    if (node.computed) return undefined;
    const obj = memberName(node.object as Node);
    const prop = node.property.type === 'Identifier' ? node.property.name : undefined;
    return obj && prop ? `${obj}.${prop}` : undefined;
  }
  if (node.type === 'ThisExpression') return 'this';
  return undefined;
}

export interface CallMatch {
  file: ParsedFile;
  block: ScriptBlock;
  call: CallExpression;
  ancestors: Node[];
  name: string;
}

/** Finds every call whose callee name satisfies the predicate, across all script blocks of the files. */
export function findCalls(files: ParsedFile[], predicate: (name: string) => boolean): CallMatch[] {
  const out: CallMatch[] = [];
  for (const file of files) {
    for (const block of file.scripts) {
      const ast = getScriptAst(block);
      if (!ast) continue;
      walkAst(ast, (node, ancestors) => {
        if (node.type !== 'CallExpression' && node.type !== 'OptionalCallExpression') return;
        const name = calleeName(node as CallExpression);
        if (name && predicate(name)) out.push({ file, block, call: node as CallExpression, ancestors, name });
      });
    }
  }
  return out;
}

/** Source text of a node within its block, collapsed and truncated. */
export function nodeSource(block: ScriptBlock, node: Node, max = 160): string {
  if (node.start == null || node.end == null) return '';
  const src = block.content.slice(node.start, node.end).replace(/\s+/g, ' ').trim();
  return src.length > max ? `${src.slice(0, max - 1)}…` : src;
}

/**
 * Awaits that settle without I/O a user waits on: a DOM tick, an overlay's answer (`await modal.result`, the user
 * is already looking at the modal) or a clipboard write.
 */
function isInstantAwait(arg: Node | null | undefined): boolean {
  if (!arg) return false;
  if (
    arg.type === 'MemberExpression' &&
    arg.property.type === 'Identifier' &&
    arg.property.name === 'result' &&
    /(modal|overlay|slideover|drawer|dialog|instance|confirm)/i.test(calleeName({ type: 'CallExpression', callee: arg.object } as any) ?? '')
  ) return true;
  if (arg.type !== 'CallExpression') return false;
  const name = calleeName(arg) ?? '';
  return /(^|\.)nextTick$|(^|\.)clipboard\.(writeText|write|copy)$|^copy$/.test(name);
}

/**
 * Whether an async function actually waits on something: an `await`, a returned value,
 * or an expression body. `async function f() { toast.add(…) }` resolves in the same tick.
 */
function doesAsyncWork(fn: Node): boolean {
  if (fn.type === 'ArrowFunctionExpression' && fn.body.type !== 'BlockStatement') return true;
  let found = false;
  walkAst((fn as any).body, (node, ancestors) => {
    if (found) return;
    // A `return` inside a nested callback says nothing about the outer function.
    if (ancestors.some((a) => /Function(Declaration|Expression)$|^ObjectMethod$|^ClassMethod$/.test(a.type))) return;
    if (node.type === 'AwaitExpression' && !isInstantAwait(node.argument as Node)) found = true;
    if (node.type === 'ForOfStatement' && node.await) found = true;
    if (node.type === 'ReturnStatement' && node.argument) found = true;
  });
  return found;
}

/**
 * Names of all `async` functions (declarations, arrow/function expressions assigned to variables, object methods).
 * With `awaitingOnly`, async functions whose body never awaits or returns anything are left out.
 */
export function asyncFunctionNames(file: ParsedFile, { awaitingOnly = false } = {}): Set<string> {
  const names = new Set<string>();
  const keep = (fn: Node) => !awaitingOnly || doesAsyncWork(fn);
  for (const block of file.scripts) {
    const ast = getScriptAst(block);
    if (!ast) continue;
    walkAst(ast, (node) => {
      if (node.type === 'FunctionDeclaration' && node.async && node.id && keep(node)) names.add(node.id.name);
      if (
        node.type === 'VariableDeclarator' &&
        node.id.type === 'Identifier' &&
        node.init &&
        (node.init.type === 'ArrowFunctionExpression' || node.init.type === 'FunctionExpression') &&
        node.init.async &&
        keep(node.init)
      ) {
        names.add(node.id.name);
      }
      if (
        (node.type === 'ObjectMethod' || node.type === 'ClassMethod') &&
        node.async &&
        node.key.type === 'Identifier' &&
        keep(node)
      ) {
        names.add(node.key.name);
      }
    });
  }
  return names;
}

/** Concatenated script source of a file (all blocks). */
export function scriptSource(file: ParsedFile): string {
  return file.scripts.map((b) => b.content).join('\n');
}
