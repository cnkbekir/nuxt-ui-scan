import type { Node } from '@babel/types';
import type { AuditContext, ParsedFile } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import type { ElementNode } from '../../core/template.js';
import { classText, directiveExp, findElements, getDirective, getStaticProp, isTag, templateFiles } from '../../core/template.js';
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

/** `text.split('')` yields characters or words of a text, and `[…].map(fn)` keeps the length of a fixed list. */
function isFixedDerivation(node: Node): boolean {
  if (node.type !== 'CallExpression' && node.type !== 'OptionalCallExpression') return false;
  const callee = node.callee as Node;
  if (callee.type !== 'MemberExpression' && callee.type !== 'OptionalMemberExpression') return false;
  const method = callee.property.type === 'Identifier' ? callee.property.name : '';
  if (method === 'split') return true;
  if (!/^(map|sort|reverse|toSorted|toReversed)$/.test(method)) return false;
  const source = callee.object as Node;
  return hasLiteralEntry(source) || isScreamingConstant(source) || isFixedDerivation(source);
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

/** `ref([{ … }])` / `reactive(TEAM_MEMBERS)`: content written in the code. Only fixed while nothing in the file changes it. */
function isReactiveLiteral(init: Node | null | undefined): boolean {
  if (init?.type !== 'CallExpression' || !REACTIVE_WRAPPERS.has(calleeName(init) ?? '')) return false;
  const arg = init.arguments[0];
  return Boolean(arg) && (hasLiteralEntry(arg) || isScreamingConstant(arg));
}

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
        if ((target === name || target === `${name}.value`) && !hasLiteralEntry(node.right)) empties = true;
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

const scriptFacts = memoize((file: ParsedFile): ScriptFacts => {
  const facts: ScriptFacts = { fixed: new Set(), props: new Set(['props', '$props']), declared: new Set() };
  for (const block of file.scripts) {
    const ast = getScriptAst(block);
    if (!ast) continue;
    walkAst(ast, (node, ancestors) => {
      const topLevel = !ancestors.some((a) => /Function|ObjectMethod|ClassMethod/.test(a.type));
      if (topLevel && node.type === 'VariableDeclarator') {
        if (node.id.type === 'Identifier' && isFixedInit(node.init)) facts.fixed.add(node.id.name);
        if (node.id.type === 'Identifier' && isReactiveLiteral(node.init) && !canBecomeEmpty(file, node.id.name)) facts.fixed.add(node.id.name);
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
  }
  return facts;
});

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
        // range(0, 5), Array(3): a count, not data.
        if (FIXED_CALL.test(parts.source)) continue;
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
        if (isDecorative(el, ancestors)) continue;
        lists++;
        const guarded =
          hasConditional(el) ||
          ancestors.some(hasConditional) ||
          (ancestors.at(-1)?.children ?? []).some((c: any) => c.type === 1 && c !== el && hasConditional(c));
        if (guarded) continue;
        violations.push(elementViolation(file, el, 'Render something useful when the list is empty, e.g. <UEmpty> or a v-if/v-else message.'));
      }
    }

    if (lists === 0) return notApplicable(ID);
    return result(ID, violations, 'low');
  },
};
