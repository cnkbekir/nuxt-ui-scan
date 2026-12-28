import type { Node } from '@babel/types';
import type { AuditContext, ParsedFile } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import type { ElementNode } from '../../core/template.js';
import { classText, directiveExp, findElements, getDirective, getEvent, getProp, getStaticProp, hasProp, hasSlot, isTag, templateFiles } from '../../core/template.js';
import { calleeName, getScriptAst, memberName, memoize, walkAst } from '../../core/script.js';
import { elementViolation, notApplicable, result } from '../helpers.js';

const ID = 'STATES_003';
const CONDITIONAL = ['if', 'else-if', 'else', 'show'];

function forParts(el: ElementNode): { aliases: string[]; source: string } | undefined {
  const exp = directiveExp(getDirective(el, 'for'));
  const m = exp?.match(/^\s*([\s\S]+?)\s+(?:in|of)\s+([\s\S]+)$/);
  if (!m) return undefined;
  const aliases = m[1].match(/[A-Za-z_$][\w$]*/g) ?? [];
  return { aliases, source: m[2].trim() };
}

function hasConditional(el: ElementNode): boolean {
  return CONDITIONAL.some((d) => getDirective(el, d));
}

/** SCREAMING_CASE names are constants by convention (`NAVIGATION_ITEMS` imported from a config file). */
const CONSTANT_NAME = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/;
const COUNT_ARG = String.raw`(?:\d+|[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*)`;
const FIXED_CALL = new RegExp(String.raw`^(?:[\w$]+\.)?(?:range|times|Array)\(\s*${COUNT_ARG}(?:\s*,\s*${COUNT_ARG})*\s*\)(?:\s*\.(?:map|fill)\([^]*\))?\s*$`);

const FIXED_FACTORIES = new Set(['Array.from', 'Array', 'Object.keys', 'Object.values', 'Object.entries', 'computed']);

/** `[{ … }, …rest]`: at least one entry is written out, so the list always shows something. */
function hasLiteralEntry(node: Node | null | undefined): boolean {
  return node?.type === 'ArrayExpression' && node.elements.some((e) => e && e.type !== 'SpreadElement');
}

const isScreamingConstant = (node: Node) => node.type === 'Identifier' && CONSTANT_NAME.test(node.name);

/** Whether a callback reads nothing but its own parameters: `(p) => p.group === 'calendar'`, not `(p) => p.id === props.id`. */
function readsOnlyItsParameters(fn: Node | undefined): boolean {
  if (fn?.type !== 'ArrowFunctionExpression' && fn?.type !== 'FunctionExpression') return false;
  if (!fn.params.every((p) => p.type === 'Identifier')) return false;
  const params = new Set(fn.params.map((p) => (p as { name: string }).name));
  let own = true;
  walkAst(fn.body, (node, ancestors) => {
    if (node.type !== 'Identifier' || params.has(node.name)) return;
    const parent = ancestors.at(-1);
    const isKey =
      ((parent?.type === 'MemberExpression' || parent?.type === 'OptionalMemberExpression') && !parent.computed && parent.property === node) ||
      (parent?.type === 'ObjectProperty' && !parent.computed && parent.key === node && !parent.shorthand);
    if (!isKey) own = false;
  });
  return own;
}

/** `list.slice(0, 5)`: the first entries of a list are there whenever the list has any. */
function keepsFirst(call: Node): boolean {
  const [from, to] = (call as any).arguments as Node[];
  return from?.type === 'NumericLiteral' && from.value === 0 && ((to?.type === 'NumericLiteral' && to.value > 0) || (to !== undefined && isScreamingConstant(to)));
}

/** `Array.from({ length: 12 }, create)` or `{ length: PAGE_SIZE }`: as many entries as the code says. */
function isCountedList(node: Node): boolean {
  if (node.type !== 'CallExpression' || calleeName(node) !== 'Array.from') return false;
  const arg = node.arguments[0];
  return (
    arg?.type === 'ObjectExpression' &&
    arg.properties.some(
      (p) =>
        p.type === 'ObjectProperty' && p.key.type === 'Identifier' && p.key.name === 'length' &&
        ((p.value.type === 'NumericLiteral' && p.value.value > 0) || isScreamingConstant(p.value as Node))
    )
  );
}

/** `text.split('')` yields characters or words of a text, and `[…].map(fn)` keeps the length of a fixed list. */
function isFixedDerivation(node: Node): boolean {
  if (node.type !== 'CallExpression' && node.type !== 'OptionalCallExpression') return false;
  const callee = node.callee as Node;
  if (callee.type !== 'MemberExpression' && callee.type !== 'OptionalMemberExpression') return false;
  const method = callee.property.type === 'Identifier' ? callee.property.name : '';
  if (method === 'split') return true;
  const source = callee.object as Node;
  // PRESETS.filter((p) => p.group === 'calendar'): the same entries on every render.
  if (method === 'filter') return isScreamingConstant(source) && readsOnlyItsParameters(node.arguments[0] as Node);
  if (method === 'slice' ? !keepsFirst(node) : !/^(map|sort|reverse|toSorted|toReversed)$/.test(method)) return false;
  return hasLiteralEntry(source) || isScreamingConstant(source) || isCountedList(source) || isFixedDerivation(source);
}

/** An initializer that can never yield an empty data list: literals, counts, Array.from(…), `cond ? x : []`. */
function isFixedInit(init: Node | null | undefined): boolean {
  if (!init) return false;
  if (isFixedDerivation(init)) return true;
  switch (init.type) {
    case 'ArrayExpression':
      return init.elements.length > 0;
    case 'ObjectExpression':
    case 'NumericLiteral':
    case 'BinaryExpression':
      return true;
    case 'TSAsExpression':
    case 'TSSatisfiesExpression':
      return isFixedInit(init.expression);
    case 'ConditionalExpression': {
      // `loading ? SKELETON_ROWS : []` — placeholders, not data. `data ? data.items : []` stays dynamic.
      const branches = [init.consequent, init.alternate];
      const isEmpty = (b: Node) => b.type === 'ArrayExpression' && b.elements.length === 0;
      const isConstant = (b: Node) => b.type === 'Identifier' && /^[A-Z][A-Z0-9_]*$/.test(b.name);
      return branches.every((b) => isFixedInit(b) || isEmpty(b) || isConstant(b)) && !branches.every(isEmpty);
    }
    case 'NewExpression':
      return init.callee.type === 'Identifier' && init.callee.name === 'Array';
    case 'CallExpression': {
      const name = calleeName(init);
      if (!name || !FIXED_FACTORIES.has(name)) return false;
      const arg = init.arguments[0];
      if (name === 'Array.from' || name === 'Array') return arg?.type === 'ObjectExpression' || arg?.type === 'NumericLiteral';
      // Object.keys(LOOKUP_TABLE) is fixed; Object.values(records.value) is data.
      if (name.startsWith('Object.')) return arg?.type === 'Identifier' || arg?.type === 'ObjectExpression';
      const fn = init.arguments[0];
      if (!fn || (fn.type !== 'ArrowFunctionExpression' && fn.type !== 'FunctionExpression')) return false;
      return fn.body.type !== 'BlockStatement' && isFixedInit(fn.body);
    }
    default:
      return false;
  }
}

const REACTIVE_WRAPPERS = new Set(['ref', 'shallowRef', 'reactive', 'shallowReactive', 'readonly']);

/** `ref([{ … }])` / `reactive(TEAM_MEMBERS)` / `ref(Array.from({ length: 12 }, create))`: content written in the code. Only fixed while nothing in the file changes it. */
function isReactiveLiteral(init: Node | null | undefined): boolean {
  if (init?.type !== 'CallExpression' || !REACTIVE_WRAPPERS.has(calleeName(init) ?? '')) return false;
  const arg = init.arguments[0];
  return Boolean(arg) && isWrittenOut(arg);
}

/** A list value that always has entries: `[first, …]`, a constant, a counted list, or the first or mapped entries of one. */
const isWrittenOut = (node: Node): boolean => hasLiteralEntry(node) || isScreamingConstant(node) || isCountedList(node) || isFixedDerivation(node);

/** Whether the file can empty a reactive list: a reassignment to anything but another written-out list, a removal, or a v-model. */
function canBecomeEmpty(file: ParsedFile, name: string): boolean {
  const n = name.replace(/\$/g, '\\$');
  const template = file.template ?? '';
  if (new RegExp(String.raw`v-model[\w:.-]*=["']${n}(?:\.value)?["']|(?<![\w$.])${n}(?:\.value)?(?:\??\.(?:splice|pop|shift)\(|(?:\.length)?\s*=[^=>])`).test(template)) return true;
  let empties = false;
  for (const block of file.scripts) {
    const ast = getScriptAst(block);
    if (!ast) continue;
    walkAst(ast, (node) => {
      if (node.type === 'AssignmentExpression') {
        const target = memberName(node.left as Node);
        if (target === `${name}.length` || target === `${name}.value.length`) empties = true;
        if ((target === name || target === `${name}.value`) && !isWrittenOut(node.right)) empties = true;
      }
      if (node.type !== 'CallExpression' && node.type !== 'OptionalCallExpression') return;
      if (new RegExp(String.raw`^${n}(\.value)?\.(splice|pop|shift)$`).test(memberName(node.callee as Node) ?? '')) empties = true;
    });
  }
  return empties;
}

interface ScriptFacts {
  fixed: Set<string>;
  props: Set<string>;
  /** Every top-level variable declared in the file (fixed or not). */
  declared: Set<string>;
}

function propNames(call: Node, ast: Node): string[] {
  if (call.type !== 'CallExpression') return [];
  const arg = call.arguments[0];
  if (arg?.type === 'ObjectExpression') {
    return arg.properties.flatMap((p) => (p.type !== 'SpreadElement' && p.key.type === 'Identifier' ? [p.key.name] : []));
  }
  if (arg?.type === 'ArrayExpression') return arg.elements.flatMap((e) => (e?.type === 'StringLiteral' ? [e.value] : []));
  const typeArg = (call as any).typeParameters?.params?.[0];
  let members: any[] | undefined;
  if (typeArg?.type === 'TSTypeLiteral') members = typeArg.members;
  else if (typeArg?.type === 'TSTypeReference' && typeArg.typeName.type === 'Identifier') {
    const name = typeArg.typeName.name;
    walkAst(ast, (n: any) => {
      if (n.type === 'TSInterfaceDeclaration' && n.id.name === name) members = n.body.body;
      if (n.type === 'TSTypeAliasDeclaration' && n.id.name === name && n.typeAnnotation.type === 'TSTypeLiteral') members = n.typeAnnotation.members;
    });
  }
  return (members ?? []).flatMap((m) => (m.key?.type === 'Identifier' ? [m.key.name] : []));
}

/** Content bundled with the app: `import features from './features.yml'`. */
const DATA_FILE = /\.(?:ya?ml|json5?|toml|csv)$/;

const peelTypes = (node: Node | null | undefined): Node | undefined => {
  while (node?.type === 'TSAsExpression' || node?.type === 'TSSatisfiesExpression' || node?.type === 'TSNonNullExpression' || node?.type === 'ParenthesizedExpression') node = node.expression;
  return node ?? undefined;
};

/** The variable a property chain starts from: `features.items as Item[]` → `features`. */
function chainRoot(node: Node | null | undefined): string | undefined {
  let cur = peelTypes(node);
  while (cur?.type === 'MemberExpression' || cur?.type === 'OptionalMemberExpression') cur = peelTypes(cur.object as Node);
  return cur?.type === 'Identifier' ? cur.name : undefined;
}

/**
 * `computed(() => props.sites.map(toItem))`: as many entries as the list the parent passed in. Also a view of a list
 * that always has entries: `computed(() => history.value.slice(0, 5))`.
 */
function isListView(init: Node | null | undefined, lists: Set<string>): boolean {
  if (init?.type !== 'CallExpression' || calleeName(init) !== 'computed') return false;
  const fn = init.arguments[0];
  if (fn?.type !== 'ArrowFunctionExpression') return false;
  const only = fn.body.type === 'BlockStatement' && fn.body.body.length === 1 ? fn.body.body[0] : undefined;
  let cur = peelTypes(fn.body.type === 'BlockStatement' ? (only?.type === 'ReturnStatement' ? only.argument : undefined) : fn.body);
  let mapped = false;
  while (cur?.type === 'CallExpression' || cur?.type === 'OptionalCallExpression') {
    const callee = cur.callee as Node;
    if (callee.type !== 'MemberExpression' && callee.type !== 'OptionalMemberExpression') return false;
    if (callee.property.type !== 'Identifier') return false;
    if (callee.property.name === 'slice' ? !keepsFirst(cur) : !/^(map|sort|reverse|toSorted|toReversed)$/.test(callee.property.name)) return false;
    mapped = true;
    cur = peelTypes(callee.object as Node);
    // (props.items ?? []).map(…)
    if (cur?.type === 'LogicalExpression') cur = peelTypes(cur.left);
  }
  const root = chainRoot(cur);
  return mapped && root !== undefined && lists.has(root);
}

/** Calls that can leave entries out, so the parent's list says nothing about the result. */
const DROPS_ENTRIES = /^(filter|find|splice|pop|shift|flatMap|reduce|slice)$/;

/**
 * `computed(() => { const shape = props.schema.shape; …; return Object.entries(shape).map(toField) })`: built from props
 * alone, entry for entry. The parent that passes the props knows whether there is anything to show.
 */
function isBuiltFromProps(init: Node | null | undefined, facts: ScriptFacts): boolean {
  if (init?.type !== 'CallExpression' || calleeName(init) !== 'computed') return false;
  const fn = init.arguments[0];
  if (fn?.type !== 'ArrowFunctionExpression' || fn.body.type !== 'BlockStatement') return false;
  const returned = fn.body.body.map((s) => (s.type === 'ReturnStatement' ? s.argument : undefined)).find(Boolean) as any;
  if (returned?.type !== 'CallExpression' || returned.callee.property?.name !== 'map') return false;
  // What the callback does with an entry does not change how many there are.
  const callback: Node = returned.arguments[0];
  let readsProps = false;
  let onlyProps = true;
  walkAst(fn.body, (node, ancestors) => {
    if (node === callback || ancestors.includes(callback)) return;
    if (node.type === 'CallExpression' || node.type === 'OptionalCallExpression') {
      const callee = node.callee as any;
      const method: string = callee.property?.name ?? '';
      if (DROPS_ENTRIES.test(method) || callee.type === 'Identifier') onlyProps = false;
    }
    if (node.type !== 'Identifier') return;
    const parent = ancestors.at(-1);
    const isKey = (parent?.type === 'MemberExpression' || parent?.type === 'OptionalMemberExpression') && !parent.computed && parent.property === node;
    if (isKey) return;
    if (node.name === 'props') readsProps = true;
    else if (facts.declared.has(node.name) && !facts.props.has(node.name)) onlyProps = false;
  });
  return readsProps && onlyProps;
}

const scriptFacts = memoize((file: ParsedFile): ScriptFacts => {
  const facts: ScriptFacts = { fixed: new Set(), props: new Set(['props', '$props']), declared: new Set() };
  for (const block of file.scripts) {
    const ast = getScriptAst(block);
    if (!ast) continue;
    const dataFiles = new Set(
      ast.program.body.flatMap((s) => (s.type === 'ImportDeclaration' && DATA_FILE.test(s.source.value) ? s.specifiers.map((x) => x.local.name) : []))
    );
    dataFiles.forEach((n) => facts.fixed.add(n));
    walkAst(ast, (node, ancestors) => {
      const topLevel = !ancestors.some((a) => /Function|ObjectMethod|ClassMethod/.test(a.type));
      if (topLevel && node.type === 'VariableDeclarator') {
        if (node.id.type === 'Identifier' && isFixedInit(node.init)) facts.fixed.add(node.id.name);
        if (node.id.type === 'Identifier' && isReactiveLiteral(node.init) && !canBecomeEmpty(file, node.id.name)) facts.fixed.add(node.id.name);
        if (node.id.type === 'Identifier' && dataFiles.has(chainRoot(node.init) ?? '')) facts.fixed.add(node.id.name);
        if (node.id.type === 'Identifier') facts.declared.add(node.id.name);
        // const rows = defineModel<Row[]>(): owned by the parent, like a prop.
        if (node.id.type === 'Identifier' && node.init?.type === 'CallExpression' && calleeName(node.init) === 'defineModel') facts.props.add(node.id.name);
        // const { data: USERS } = await useFetch(…)
        if (node.id.type === 'ObjectPattern') {
          for (const p of node.id.properties) if (p.type === 'ObjectProperty' && p.value.type === 'Identifier') facts.declared.add(p.value.name);
        }
      }
      if (node.type === 'CallExpression' && calleeName(node) === 'defineProps') propNames(node, ast).forEach((n) => facts.props.add(n));
    });
    for (const s of ast.program.body) {
      if (s.type !== 'VariableDeclaration') continue;
      for (const d of s.declarations) {
        if (d.id.type !== 'Identifier') continue;
        if (isListView(d.init, facts.props) || isBuiltFromProps(d.init, facts)) facts.props.add(d.id.name);
        if (isListView(d.init, facts.fixed)) facts.fixed.add(d.id.name);
      }
    }
  }
  return facts;
});

/**
 * A wrapper that draws the empty state of this list itself: `<List><template #empty>` or
 * `<FormContainer :is-empty="items.length === 0" empty-message="…">`. Only for the list the wrapper tests, and not for
 * one nested in an outer v-for item.
 */
function wrapperHandlesEmpty(ancestors: ElementNode[], source: string): boolean {
  const list = source.match(/[\w$]+(?=[^\w$]*$)/)?.[0] ?? source;
  for (const el of [...ancestors].reverse()) {
    if (/[A-Z-]/.test(el.tag)) {
      if (hasSlot(el, 'empty')) return true;
      const flag = getProp(el, 'is-empty') ?? getProp(el, 'empty');
      if (flag?.kind === 'bound' && new RegExp(String.raw`(?<![\w$])${list.replace(/\$/g, '\\$')}(?![\w$])`).test(flag.value ?? '')) return true;
    }
    if (getDirective(el, 'for')) return false;
  }
  return false;
}

/**
 * The last entry cannot be removed: the row's remove button is `:disabled="rows.length === 1"` or only there with
 * `v-if="rows.length > 1"`, so the list never gets to zero.
 */
function keepsOneEntry(row: ElementNode, source: string): boolean {
  if (!/^[\w$.]+$/.test(source)) return false;
  const length = String.raw`(?<![\w$.])${source.replace(/[$.]/g, '\\$&')}\??\.length\s*`;
  const last = new RegExp(String.raw`${length}(?:===?\s*1\b|<=\s*1\b|<\s*2\b)`);
  const more = new RegExp(String.raw`${length}(?:>\s*1\b|>=\s*2\b)`);
  return (
    findElements(row, (e) => {
      if (!/remove|delete|splice/i.test(directiveExp(getEvent(e, 'click')) ?? '')) return false;
      return last.test(getProp(e, 'disabled')?.value ?? '') || ['if', 'show'].some((d) => more.test(directiveExp(getDirective(e, d)) ?? ''));
    }).length > 0
  );
}

const LIST_PARENTS = new Set(['ul', 'ol', 'dl', 'tbody', 'tr']);

/** The list has a row that is always there: a "Total" line after the `v-for` rows of a <dl>, an "All" entry in a <ul>. */
function hasPermanentRow(el: ElementNode, parent: ElementNode | undefined): boolean {
  if (!parent || !LIST_PARENTS.has(parent.tag)) return false;
  return parent.children.some((c) => c.type === 1 && c !== el && c.tag === el.tag && !hasConditional(c) && !getDirective(c, 'for') && !hasProp(c, 'aria-hidden'));
}

/** Decorative or optional repeats where "nothing" is the right empty state. */
function isDecorative(el: ElementNode, ancestors: ElementNode[]): boolean {
  if (isTag(el, 'USkeleton') || getStaticProp(el, 'role') === 'alert') return true;
  return [el, ...ancestors].some((a) => getStaticProp(a, 'aria-hidden') === 'true' || /\bpointer-events-none\b/.test(classText(a)));
}

export const emptyStatePresentRule: Rule = {
  id: ID,
  name: 'Lists Have Empty States',
  category: 'states',
  kind: 'suggestion',
  weight: 0,
  description: 'Suggests an empty state (v-if/v-else, <UEmpty>) for lists rendered from dynamic data.',
  check: (ctx: AuditContext): RuleResult => {
    const violations: RuleViolation[] = [];
    let lists = 0;

    for (const file of templateFiles(ctx.vueFiles)) {
      const facts = scriptFacts(file);
      for (const { el, ancestors } of findElements(file.templateAst, (e) => Boolean(getDirective(e, 'for')))) {
        const parts = forParts(el);
        if (!parts || /^[\[{\d'"`]/.test(parts.source)) continue; // literal arrays, ranges, objects
        // range(0, 5), Array(3), Math.min(pageSize, 10): a count, not data.
        if (FIXED_CALL.test(parts.source) || /^Math\.\w+\(/.test(parts.source)) continue;
        // Characters or words of a text; slots forwarded to a wrapped component.
        if (/\.split\([^()]*\)$/.test(parts.source) || /(^|[\s(])\$slots\b/.test(parts.source)) continue;
        const root = parts.source.split(/[.?[(\s]/)[0];
        // A SCREAMING_CASE name declared here with a dynamic value (`const USERS = ref([])`) is still data.
        if (facts.fixed.has(root) || (CONSTANT_NAME.test(root) && !facts.declared.has(root))) continue;
        // A nested loop over the outer item (section.fields) is part of that item, not a data list.
        if (ancestors.some((a) => forParts(a)?.aliases.includes(root))) continue;
        // Lists received as props: the parent that loads the data owns the empty state.
        if (facts.props.has(root)) continue;
        // mergeParts(message.parts): the same list, prepared for display. byCategory(props.categoryId) looks up other data.
        const argument = parts.source.match(/^[\w$]+\(\s*([\w$]+)(?:\??\.[\w$]+)*\s*\)$/);
        if (argument && facts.props.has(argument[1]) && /(?:[^su]s|list|List)\s*\)$/.test(parts.source)) continue;
        if (isDecorative(el, ancestors) || keepsOneEntry(el, parts.source) || hasPermanentRow(el, ancestors.at(-1))) continue;
        // router.getRoutes(): the route table written in the code.
        if (/^[\w$]*router\.getRoutes\(\)$/i.test(parts.source)) continue;
        lists++;
        const guarded =
          hasConditional(el) ||
          ancestors.some(hasConditional) ||
          wrapperHandlesEmpty(ancestors, parts.source) ||
          (ancestors.at(-1)?.children ?? []).some((c: any) => c.type === 1 && c !== el && hasConditional(c));
        if (guarded) continue;
        violations.push(elementViolation(file, el, 'Render something useful when the list is empty, e.g. <UEmpty> or a v-if/v-else message.'));
      }
    }

    if (lists === 0) return notApplicable(ID);
    return result(ID, violations, 'low');
  },
};
