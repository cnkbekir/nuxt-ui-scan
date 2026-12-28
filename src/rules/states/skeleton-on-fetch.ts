import type { CallExpression, Node } from '@babel/types';
import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import { nodeViolation, notApplicable, result } from '../helpers.js';
import { directiveExp, findElements, getDirective } from '../../core/template.js';
import { findFetchUsages, identPattern, onlyFeedsOnDemandUi, readsKey, type FetchUsage } from './fetch.js';
import { handlerKind } from './error-state-handled.js';

const ID = 'STATES_001';
const LOADING_KEYS = ['pending', 'status', 'asyncStatus', 'isLoading', 'isPending', 'isFetching'];

/**
 * The component renders a skeleton while its data is still empty. Only credited when no other fetch in the file
 * reads a loading state: then the skeleton belongs to that fetch, not this one.
 */
function rendersOwnSkeleton(u: FetchUsage, all: FetchUsage[]): boolean {
  if (!u.file.templateAst) return false;
  if (all.some((o) => o !== u && o.file === u.file && readsKey(o, LOADING_KEYS))) return false;
  return findElements(u.file.templateAst, (e) => /^(U|u-)?skeleton$/i.test(e.tag)).length > 0;
}

/** The expression a `default: () => …` option returns. */
function defaultReturn(call: CallExpression): Node | undefined {
  for (const arg of call.arguments) {
    if (arg.type !== 'ObjectExpression') continue;
    for (const p of arg.properties) {
      if (p.type === 'SpreadElement' || p.key.type !== 'Identifier' || p.key.name !== 'default') continue;
      const fn = p.type === 'ObjectMethod' ? p : p.value;
      if (fn.type !== 'ArrowFunctionExpression' && fn.type !== 'FunctionExpression' && fn.type !== 'ObjectMethod') return undefined;
      if (fn.body.type !== 'BlockStatement') return fn.body;
      const ret = fn.body.body.find((st) => st.type === 'ReturnStatement');
      return ret?.type === 'ReturnStatement' ? (ret.argument ?? undefined) : undefined;
    }
  }
  return undefined;
}

const isPositiveCount = (n: Node | undefined): boolean => n?.type === 'NumericLiteral' && n.value > 0;
const callee = (c: CallExpression): string =>
  c.callee.type === 'Identifier'
    ? c.callee.name
    : c.callee.type === 'MemberExpression' && !c.callee.computed && c.callee.property.type === 'Identifier'
      ? c.callee.property.name
      : '';

/** Drops type assertions, parentheses and `.fill(x)` / `.map(fn)` around a list. */
function peel(n: Node | null | undefined): Node | undefined {
  while (n) {
    if (n.type === 'TSAsExpression' || n.type === 'TSSatisfiesExpression' || n.type === 'TSNonNullExpression' || n.type === 'ParenthesizedExpression') n = n.expression;
    else if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && ['fill', 'map'].includes(callee(n))) n = n.callee.object;
    else return n;
  }
  return undefined;
}

/** `range(10)`, `range(0, 10)`, `range(0, 10, 1)`: numeric bounds that give at least one item. */
function nonEmptyRange(args: Node[]): boolean {
  if (args.length === 0 || args.length > 3 || !args.every((a) => a.type === 'NumericLiteral')) return false;
  const [a, b, step = 1] = args.map((x) => (x as { value: number }).value);
  return args.length === 1 ? a > 0 : step > 0 && b > a;
}

/** A fixed-size list: `Array(n)`, `new Array(n)`, `[...Array(n)]`, `Array.from({ length: n })`, `range(a, b)`, `times(n)`. */
function isFixedList(n: Node | undefined): boolean {
  if (!n) return false;
  if (n.type === 'NewExpression' && n.callee.type === 'Identifier' && n.callee.name === 'Array') {
    return n.arguments.length === 1 && isPositiveCount(n.arguments[0] as Node);
  }
  if (n.type === 'ArrayExpression') {
    const [only] = n.elements;
    return n.elements.length === 1 && only?.type === 'SpreadElement' && isFixedList(peel(only.argument));
  }
  if (n.type !== 'CallExpression') return false;
  const name = callee(n);
  const args = n.arguments as Node[];
  if (name === 'Array' && n.callee.type === 'Identifier') return args.length === 1 && isPositiveCount(args[0]);
  if (name === 'from' && n.callee.type === 'MemberExpression' && n.callee.object.type === 'Identifier' && n.callee.object.name === 'Array') {
    const o = args[0];
    return (
      o?.type === 'ObjectExpression' &&
      o.properties.some((p) => p.type === 'ObjectProperty' && !p.computed && p.key.type === 'Identifier' && p.key.name === 'length' && isPositiveCount(p.value))
    );
  }
  if (name === 'times') return isPositiveCount(args[0]);
  if (name === 'range') return nonEmptyRange(args);
  return false;
}

/**
 * `default: () => Array(20).fill(null)`: the data starts as a list of placeholders, so the list renders
 * its placeholder items (usually skeleton cards) until the response replaces them.
 */
function placeholderDefault(u: FetchUsage): boolean {
  return isFixedList(peel(defaultReturn(u.call)));
}

/**
 * A composable's request with `immediate: false` does not run while the page renders: the caller starts it with the
 * returned `execute` and can await it. A component that starts its own request still shows its loading state.
 */
function startedByCaller(u: FetchUsage): boolean {
  if (u.file.relativePath.endsWith('.vue')) return false;
  return u.call.arguments.some(
    (a) =>
      a.type === 'ObjectExpression' &&
      a.properties.some((p) => p.type === 'ObjectProperty' && p.key.type === 'Identifier' && p.key.name === 'immediate' && p.value.type === 'BooleanLiteral' && !p.value.value)
  );
}

/**
 * An optional extra that only runs in the browser (`server: false`) and draws nothing at all without its data: the
 * component's one root element is `v-if="commit"`. A placeholder would flash and vanish for everybody who has none.
 */
function isOptionalExtra(u: FetchUsage): boolean {
  if (!u.file.templateAst || !u.dataLocal || /(^|\/)(pages|layouts)\//.test(u.file.relativePath)) return false;
  const clientOnly = u.call.arguments.some(
    (a) =>
      a.type === 'ObjectExpression' &&
      a.properties.some((p) => p.type === 'ObjectProperty' && p.key.type === 'Identifier' && p.key.name === 'server' && p.value.type === 'BooleanLiteral' && !p.value.value)
  );
  const roots = u.file.templateAst.children.filter((c) => c.type === 1 || c.type === 5 || (c.type === 2 && c.content.trim() !== ''));
  if (!clientOnly || roots.length !== 1 || roots[0].type !== 1) return false;
  const condition = directiveExp(getDirective(roots[0], 'if')) ?? '';
  return new RegExp(`^\\s*${identPattern(u.dataLocal)}`).test(condition) && !/\|\|/.test(condition);
}

export const skeletonOnFetchRule: Rule = {
  id: ID,
  name: 'Loading State For Non-blocking Fetches',
  category: 'states',
  kind: 'check',
  weight: 10,
  description:
    'Lazy or non-awaited useFetch/useAsyncData calls render before data arrives; read pending/status and show a <USkeleton> or loading prop.',
  check: (ctx: AuditContext): RuleResult => {
    // A handler that only computes in memory (sample data, formatting) resolves at once: nothing to show meanwhile.
    const usages = findFetchUsages(ctx).filter(
      (u) => (u.lazy || !u.awaited) && !onlyFeedsOnDemandUi(u) && handlerKind(u) !== 'memory'
    );
    if (usages.length === 0) return notApplicable(ID);

    const all = findFetchUsages(ctx);
    const violations: RuleViolation[] = usages
      .filter((u) => !readsKey(u, LOADING_KEYS))
      .filter((u) => !rendersOwnSkeleton(u, all))
      .filter((u) => !placeholderDefault(u))
      .filter((u) => !startedByCaller(u) && !isOptionalExtra(u))
      .map((u) =>
        nodeViolation(
          u.file,
          u.block,
          u.call,
          `${u.name}() does not block rendering here, but its loading state is never read. Destructure { status } and show <USkeleton> / :loading while status === 'pending'.`
        )
      );

    return result(ID, violations, 'high');
  },
};
