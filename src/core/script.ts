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

/**
 * Caches a value derived from one file or script block. A scan asks for the same facts in several rules, and a
 * long-lived caller (the ESLint plugin) re-runs the rules after every edit: only the edited file is parsed again,
 * so every other file keeps its object and its cached facts.
 */
export function memoize<K extends object, V>(compute: (key: K) => V): (key: K) => V {
  const cache = new WeakMap<K, V>();
  return (key) => {
    if (cache.has(key)) return cache.get(key)!;
    const value = compute(key);
    cache.set(key, value);
    return value;
  };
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

/** Every named call of a script block, in walk order. */
const namedCalls = memoize((block: ScriptBlock): Array<Pick<CallMatch, 'call' | 'ancestors' | 'name'>> => {
  const calls: Array<Pick<CallMatch, 'call' | 'ancestors' | 'name'>> = [];
  const ast = getScriptAst(block);
  if (!ast) return calls;
  walkAst(ast, (node, ancestors) => {
    if (node.type !== 'CallExpression' && node.type !== 'OptionalCallExpression') return;
    const name = calleeName(node as CallExpression);
    if (name) calls.push({ call: node as CallExpression, ancestors, name });
  });
  return calls;
});

/** Finds every call whose callee name satisfies the predicate, across all script blocks of the files. */
export function findCalls(files: ParsedFile[], predicate: (name: string) => boolean): CallMatch[] {
  const out: CallMatch[] = [];
  for (const file of files) {
    for (const block of file.scripts) {
      for (const c of namedCalls(block)) {
        if (predicate(c.name)) out.push({ file, block, call: c.call, ancestors: c.ancestors, name: c.name });
      }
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
 * is already looking at the modal), a clipboard write, the system share sheet, a view transition or a route change.
 */
function isInstantAwait(arg: Node | null | undefined): boolean {
  if (!arg) return false;
  if (
    arg.type === 'MemberExpression' &&
    arg.property.type === 'Identifier' &&
    arg.property.name === 'result' &&
    // `await modal.result` or `await modal.open(props).result`
    (arg.object.type === 'CallExpression'
      ? /(modal|overlay|slideover|drawer|dialog|confirm)\w*\.open$/i.test(calleeName(arg.object) ?? '')
      : /(modal|overlay|slideover|drawer|dialog|instance|confirm)/i.test(memberName(arg.object as Node) ?? ''))
  ) return true;
  // `await transition.finished` / `.ready`: a view transition animating, not a request.
  if (
    arg.type === 'MemberExpression' &&
    arg.property.type === 'Identifier' &&
    /^(finished|ready|updateCallbackDone)$/.test(arg.property.name) &&
    /transition/i.test(memberName(arg.object as Node) ?? '')
  ) return true;
  if (arg.type !== 'CallExpression') return false;
  const name = calleeName(arg) ?? '';
  // Navigation: the route change itself is the feedback (and Nuxt shows its loading indicator).
  return /(^|\.)nextTick$|(^|\.)clipboard\.(writeText|write|copy)$|^copy(ToClipboard|Text)?$|^navigateTo$|^(router|\$router)\.(push|replace)$|(^|\.)navigator\.share$/.test(name);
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
  return (awaitingOnly ? awaitingAsyncNames : allAsyncNames)(file);
}

const allAsyncNames = memoize((file: ParsedFile) => collectAsyncNames(file, false));
const awaitingAsyncNames = memoize((file: ParsedFile) => collectAsyncNames(file, true));

function collectAsyncNames(file: ParsedFile, awaitingOnly: boolean): Set<string> {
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

/** Functions of a file by name: declarations and functions assigned to a variable. */
export const functionsOf = memoize((file: ParsedFile): Map<string, Node> => {
  const fns = new Map<string, Node>();
  for (const block of file.scripts) {
    const ast = getScriptAst(block);
    if (!ast) continue;
    walkAst(ast, (node) => {
      if (node.type === 'FunctionDeclaration' && node.id) fns.set(node.id.name, node);
      if (
        node.type === 'VariableDeclarator' &&
        node.id.type === 'Identifier' &&
        (node.init?.type === 'ArrowFunctionExpression' || node.init?.type === 'FunctionExpression')
      ) {
        fns.set(node.id.name, node.init);
      }
    });
  }
  return fns;
});

/** The function a template handler runs when it is one plain call: `save`, `save()`, `save(row)`, `() => save(row)`. */
export function plainCallName(handler: string): string | undefined {
  return handler.match(/^\s*(?:\([^)]*\)\s*=>\s*)?([\w$]+)\s*(?:\([^;()]*\)\s*)?;?\s*$/)?.[1];
}

/** Concatenated script source of a file (all blocks). */
export function scriptSource(file: ParsedFile): string {
  return file.scripts.map((b) => b.content).join('\n');
}

/**
 * Imports that only run on a server: Node built-ins, ORMs and database drivers, server SDKs, the better-auth server
 * (not `better-auth/vue` or `better-auth/client`), and `@nuxt/kit` (a Nuxt module runs in Node at build time).
 * Imports from a `server/` folder or h3 are left out: universal code may share constants or types with the server.
 */
const SERVER_ONLY_IMPORT = [
  /^node:/,
  /^(drizzle-orm|@prisma\/client|pg|mysql2|mongoose|firebase-admin|nodemailer|ioredis|stripe)(\/|$)/,
  /^better-auth(\/(adapters|api|plugins|node)(\/|$)|$)/,
  /^@better-auth\/(?!client\b)[\w-]+(\/(?!client\b)[\w/-]*)?$/,
  /^@aws-sdk\//,
  // Build-time Node code: Nuxt modules.
  /^(@nuxt\/kit|nuxt\/kit)$/,
];

/** Whether a script block imports a server-only module, so it cannot be client code. */
export const importsServerOnly = memoize((block: ScriptBlock): boolean => {
  const ast = getScriptAst(block);
  if (!ast) return false;
  return ast.program.body.some(
    (s) => s.type === 'ImportDeclaration' && s.importKind !== 'type' && SERVER_ONLY_IMPORT.some((re) => re.test(s.source.value))
  );
});
