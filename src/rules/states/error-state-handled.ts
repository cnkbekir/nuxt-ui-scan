import type { Node } from '@babel/types';
import type { AuditContext, ScriptBlock } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import { calleeName, getScriptAst, memoize, walkAst } from '../../core/script.js';
import { findComponent, findElements, getDirective, getStaticProp, isTag } from '../../core/template.js';
import { nodeViolation, notApplicable, result } from '../helpers.js';
import type { FetchUsage } from './fetch.js';
import { findFetchUsages, hasOption, identPattern, readsKey } from './fetch.js';

const ID = 'STATES_002';

function containsOnErrorProp(node: Node): boolean {
  let found = false;
  walkAst(node, (n) => {
    if (found) return;
    if ((n.type === 'ObjectProperty' || n.type === 'ObjectMethod') && n.key.type === 'Identifier' && n.key.name === 'onError') {
      found = true;
    }
  });
  return found;
}

const registersQueryErrorHandler = memoize((block: ScriptBlock): boolean => {
  const ast = getScriptAst(block);
  if (!ast) return false;
  let found = false;
  walkAst(ast, (node) => {
    if (found) return;
    if (node.type === 'NewExpression' && node.callee.type === 'Identifier' && node.callee.name === 'QueryCache') {
      if (node.arguments.some((a) => containsOnErrorProp(a))) found = true;
    } else if (node.type === 'CallExpression') {
      const isPiniaColadaUse = node.arguments.some(
        (a) => a.type === 'Identifier' && (a.name === 'PiniaColada' || a.name === 'PiniaColadaQueryHooks')
      );
      const isHooksCall = node.callee.type === 'Identifier' && node.callee.name === 'PiniaColadaQueryHooks';
      if ((isPiniaColadaUse || isHooksCall) && node.arguments.some((a) => containsOnErrorProp(a))) found = true;
    }
  });
  return found;
});

function hasGlobalQueryErrorHandler(ctx: AuditContext): boolean {
  return [...ctx.vueFiles, ...ctx.tsFiles].some((file) => file.scripts.some(registersQueryErrorHandler));
}

/** Nuxt Content reads its bundled database; a missing page is handled with createError(404). */
const LOCAL_CONTENT = /^(queryCollection|queryContent)/;

/** Name of the call a chain starts from: `queryCollection('x').where(…).first()` → `queryCollection`. */
function chainRootName(node: Node): string | undefined {
  let n: any = node;
  while (n) {
    if (n.type === 'TSAsExpression' || n.type === 'TSNonNullExpression' || n.type === 'ParenthesizedExpression') n = n.expression;
    else if (n.type === 'CallExpression' || n.type === 'OptionalCallExpression') n = n.callee;
    else if (n.type === 'MemberExpression' || n.type === 'OptionalMemberExpression') n = n.object;
    else break;
  }
  return n?.type === 'Identifier' ? n.name : undefined;
}

/**
 * Local names that hold a Nuxt Content query: `const query = queryCollection('docs').where(…)`, or a helper that returns
 * one (`const buildQuery = () => { let query = queryCollection('page'); …; return query }`). An awaited result is data.
 */
const contentQueryNames = memoize((block: ScriptBlock): Set<string> => {
  const names = new Set<string>();
  const ast = getScriptAst(block);
  if (!ast || !/\bquery(Collection|Content)/.test(block.content)) return names;
  const sources: Array<{ name: string; values: Node[] }> = [];
  const add = (name: string, value: Node) => {
    if (value.type === 'FunctionDeclaration' || value.type === 'FunctionExpression' || value.type === 'ArrowFunctionExpression') {
      const returned = returnedNodes(value);
      if (!value.async && returned.length > 0) sources.push({ name, values: returned });
    } else sources.push({ name, values: [value] });
  };
  walkAst(ast, (n) => {
    if (n.type === 'FunctionDeclaration' && n.id) add(n.id.name, n);
    if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && n.init) add(n.id.name, n.init);
  });
  // A name may build on another one: candidates = buildQuery().select('path').
  for (let grew = true; grew; ) {
    grew = false;
    for (const { name, values } of sources) {
      if (names.has(name) || !values.every((v) => isContentRoot(chainRootName(v), names))) continue;
      names.add(name);
      grew = true;
    }
  }
  return names;
});

const isContentRoot = (root: string | undefined, names: Set<string>): boolean => root !== undefined && (LOCAL_CONTENT.test(root) || names.has(root));

/** What a function returns: its expression body or the arguments of its own return statements. */
function returnedNodes(fn: Node): Node[] {
  const body = (fn as any).body as Node;
  if (body.type !== 'BlockStatement') return [body];
  const returned: Node[] = [];
  walkAst(body, (n, ancestors) => {
    if (n.type === 'ReturnStatement' && n.argument && !ancestors.some((a) => /Function/.test(a.type))) returned.push(n.argument);
  });
  return returned;
}

/**
 * Awaiting only Nuxt Content: `queryCollection(…).all()`, or `Promise.all([…])` over such queries (or literal
 * fallbacks like `locale === 'en' ? [] : queryCollection('docs_en').all()`).
 */
function awaitsLocalContent(node: Node, names: Set<string>): boolean {
  const n: any = node;
  if (!n) return false;
  if (n.type === 'ArrayExpression') return true;
  if (n.type === 'ConditionalExpression') return awaitsLocalContent(n.consequent, names) && awaitsLocalContent(n.alternate, names);
  if (n.type === 'CallExpression' && calleeName(n) === 'Promise.all' && n.arguments[0]?.type === 'ArrayExpression') {
    return n.arguments[0].elements.every((e: Node | null) => e && awaitsLocalContent(e, names));
  }
  return isContentRoot(chainRootName(n), names);
}

/** The handler catches its own failure (`.catch(…)` or try/catch), so useAsyncData never sets `error`. */
function contains(node: Node, test: (n: Node) => boolean): boolean {
  let found = false;
  walkAst(node, (n) => {
    if (!found && test(n)) found = true;
  });
  return found;
}

function catchesOwnErrors(fn: Node): boolean {
  const body = (fn as any).body as Node;
  const returned: Node[] = body.type === 'BlockStatement' ? [] : [body];
  const tries: Node[] = [];
  walkAst(body, (n, ancestors) => {
    if (ancestors.some((a) => /Function/.test(a.type))) return;
    if (n.type === 'ReturnStatement' && n.argument) returned.push(n.argument);
    if (n.type === 'TryStatement') tries.push(n);
  });
  // `return $fetch(…).catch(() => null)` / `return await x.catch(…)`: the promise handed back cannot reject.
  const catchCall = (n: Node) =>
    n.type === 'CallExpression' &&
    n.callee.type === 'MemberExpression' &&
    n.callee.property.type === 'Identifier' &&
    n.callee.property.name === 'catch' &&
    n.callee.object.type === 'CallExpression';
  const unwrap = (n: Node): Node => (n.type === 'AwaitExpression' ? unwrap(n.argument as Node) : n);
  if (returned.length > 0 && returned.every((r) => catchCall(unwrap(r)))) return true;
  // try { … await work … } catch { no rethrow }: the awaited work is guarded.
  return tries.some(
    (t: any) =>
      t.handler &&
      contains(t.block, (n) => n.type === 'AwaitExpression' || (n.type === 'ReturnStatement' && Boolean(n.argument))) &&
      !contains(t.handler.body, (n) => n.type === 'ThrowStatement') &&
      // Work after the try block is not guarded.
      !contains(body, (n) => n.type === 'AwaitExpression' && !contains(t.block, (m) => m === n))
  );
}
/** Synchronous getters that would otherwise look like `get…` I/O (Date, DOM, Web Storage). */
const SYNC_GETTER = /\.get(Time|Date|Day|FullYear|Month|Hours|Minutes|Seconds|Milliseconds|TimezoneOffset|UTC\w*|Attribute|Item|ComputedStyle|BoundingClientRect)$/;
/** Callee names that suggest network or storage I/O inside a useAsyncData handler. */
const IO_CALL = /fetch|query|request|api|axios|supabase|firebase|firestore|client|\bdb\b|sql|load|graphql|gql|rpc|invoke|send|post|http|^get[A-Z_]|\.get[A-Z_]|^list[A-Z]|\.list[A-Z]|^find[A-Z]|\.find[A-Z]/i;

const SYNC_METHODS = /\.(map|filter|reduce|slice|concat|sort|flat|flatMap|find|some|every|toSorted|toReversed|join|split|trim)$|^(Array\.from|Object\.(keys|values|entries|fromEntries)|structuredClone|JSON\.parse)$/;

/** A handler that returns a call (`() => repo.all()`) may be returning a promise. */
function returnsCall(fn: Node): boolean {
  return returnedNodes(fn).some((r) => r.type === 'CallExpression' && !SYNC_METHODS.test(calleeName(r) ?? '.?'));
}

/** `queryCollection(getBlogCollection(locale))`: the call only picks which collection to read. */
function namesCollection(call: Node, ancestors: Node[]): boolean {
  const parent = ancestors.at(-1);
  return (
    parent?.type === 'CallExpression' &&
    parent.callee.type === 'Identifier' &&
    LOCAL_CONTENT.test(parent.callee.name) &&
    parent.arguments[0] === call
  );
}

/**
 * Whether the async-data handler only computes in memory (sample data, formatting):
 * no await, no I/O-looking call, no Nuxt Content query. Such a handler cannot fail like a request.
 */
export function handlerKind(u: FetchUsage): 'content' | 'memory' | 'io' | 'caught' {
  if (!/AsyncData$/.test(u.name)) return 'io';
  const fn = u.call.arguments.find((a) => a.type === 'ArrowFunctionExpression' || a.type === 'FunctionExpression');
  if (!fn) return 'io';
  if (catchesOwnErrors(fn as Node)) return 'caught';
  const queries = contentQueryNames(u.block);
  let content = false;
  let io = false;
  walkAst(fn as Node, (n, ancestors) => {
    if (n.type === 'AwaitExpression' && !awaitsLocalContent(n.argument as Node, queries)) io = true;
    if (n.type === 'CallExpression') {
      const name = calleeName(n) ?? '';
      if (isContentRoot(name.split('.')[0], queries)) content = true;
      else if (IO_CALL.test(name) && !SYNC_GETTER.test(name) && !namesCollection(n, ancestors)) io = true;
    }
  });
  if (content && !io) return 'content'; // queryCollection(…).first() returns the query chain
  if (!io && returnsCall(fn as Node)) io = true;
  return io ? 'io' : 'memory';
}

/** `if (!page.value) throw createError(…)` / showError: the error page takes over. */
function escalatesToErrorPage(u: FetchUsage): boolean {
  if (!u.dataLocal) return false;
  const script = u.file.scripts.map((b) => b.content).join('\n');
  const guard = new RegExp(`if\\s*\\(\\s*!\\s*${identPattern(u.dataLocal)}\\.value[^)]*\\)\\s*\\{?\\s*(throw\\s+createError|showError)\\s*\\(`);
  return guard.test(script);
}

/** The template shows <UError> / <UAlert color="error"> in a branch guarded by the data (`v-if="data"` … `v-else`). */
function rendersErrorBranch(u: FetchUsage): boolean {
  if (!u.dataLocal || !u.file.templateAst) return false;
  const ref = new RegExp(identPattern(u.dataLocal));
  const guarded = findElements(u.file.templateAst, (e) => ref.test(getDirective(e, 'if')?.exp ? (getDirective(e, 'if')!.exp as any).content : ''));
  if (guarded.length === 0) return false;
  return (
    findElements(u.file.templateAst, (e) => isTag(e, 'UError') || (isTag(e, 'UAlert') && getStaticProp(e, 'color') === 'error')).length > 0
  );
}

function isErrorPage(u: FetchUsage): boolean {
  return /(^|\/)error\.vue$/.test(u.file.relativePath);
}

export const errorStateHandledRule: Rule = {
  id: ID,
  name: 'Fetch Errors Are Handled',
  category: 'states',
  kind: 'check',
  weight: 10,
  description: 'Results of useFetch/useAsyncData must read error (or be inside <NuxtErrorBoundary>) so failures are shown, not silently empty.',
  check: (ctx: AuditContext): RuleResult => {
    const usages = findFetchUsages(ctx);
    if (usages.length === 0) return notApplicable(ID);

    const globalQueryErrorHandler = hasGlobalQueryErrorHandler(ctx);
    const violations: RuleViolation[] = [];
    for (const u of usages) {
      if (u.name === 'useQuery' && (globalQueryErrorHandler || hasOption(u.call, 'onError'))) continue;
      if (readsKey(u, ['error', 'isError'])) continue;
      if (u.file.templateAst && findComponent([u.file], ['NuxtErrorBoundary'])) continue;
      if (isErrorPage(u) || escalatesToErrorPage(u) || rendersErrorBranch(u)) continue;
      if (handlerKind(u) !== 'io') continue;
      violations.push(
        nodeViolation(
          u.file,
          u.block,
          u.call,
          `The error from ${u.name}() is never read. Destructure { error } and render <UAlert color="error" /> (or <UError>) when it is set.`
        )
      );
    }

    return result(ID, violations, 'medium');
  },
};
