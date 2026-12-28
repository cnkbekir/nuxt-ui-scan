import type { Node } from '@babel/types';
import type { AuditContext, ParsedFile } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import type { ElementNode } from '../../core/template.js';
import { directiveExp, findElements, getDirective, getEvent, getProp, getStaticProp, isTag, templateFiles } from '../../core/template.js';
import { asyncFunctionNames, functionsOf, memberName, memoize, plainCallName, walkAst } from '../../core/script.js';
import { elementViolation, notApplicable, result } from '../helpers.js';

const ID = 'STATES_004';

function callsAsync(handler: string | undefined, asyncNames: Set<string>): boolean {
  if (!handler) return false;
  if (/^\s*async\b/.test(handler) || /\bawait\b/.test(handler)) return true;
  const ids = handler.match(/[A-Za-z_$][\w$]*/g) ?? [];
  return ids.some((id) => asyncNames.has(id));
}

const PENDING_FLAG = /(loading|pending|busy|submitting|saving|processing|uploading|sending|deleting|removing|fetching|refreshing|generating|exporting|importing)/i;

function showsPending(el: ElementNode, inspectContent = false): boolean {
  if (getProp(el, 'loading') || getProp(el, 'loading-auto') || getProp(el, 'disabled')?.kind === 'bound') return true;
  // :aria-busy announces the pending state (and usually pairs with a spinner icon or :aria-disabled).
  if (getProp(el, 'aria-busy')?.kind === 'bound') return true;
  // A bound prop driven by a pending flag (e.g. :icon="busy ? 'i-lucide-loader' : 'i-lucide-heart'").
  if (el.props.some((p: any) => p.type === 7 && p.name === 'bind' && PENDING_FLAG.test(p.exp?.content ?? ''))) return true;
  if (!inspectContent) return false;
  // The button's own content switches on a pending flag (<UIcon v-else-if="state === 'pending'" class="animate-spin" />).
  return (
    findElements(el, (c) => c !== el && c.props.some((p: any) => p.type === 7 && ['if', 'else-if', 'show'].includes(p.name) && PENDING_FLAG.test(p.exp?.content ?? ''))).length > 0
  );
}

/** Refs a function assigns before its first await, with the assigned value: `step.value = 'creating'; await …`. */
function assignedBeforeAwait(fn: Node): Map<string, Node> {
  const assigned = new Map<string, Node>();
  const awaits = (n: Node): boolean => {
    let found = false;
    walkAst(n, (c) => {
      if (c.type === 'AwaitExpression') found = true;
    });
    return found;
  };
  const read = (statements: Node[]): void => {
    for (const s of statements) {
      if (s.type === 'TryStatement') return read(s.block.body);
      if (awaits(s)) return;
      if (s.type !== 'ExpressionStatement' || s.expression.type !== 'AssignmentExpression' || s.expression.operator !== '=') continue;
      const target = memberName(s.expression.left as Node);
      if (target?.endsWith('.value')) assigned.set(target.slice(0, -'.value'.length), s.expression.right);
    }
  };
  const body = (fn as any).body as Node;
  if (body.type === 'BlockStatement') read(body.body);
  return assigned;
}

const isOff = (n: Node) => n.type === 'NullLiteral' || (n.type === 'BooleanLiteral' && !n.value) || (n.type === 'Identifier' && n.name === 'undefined');

/** Refs that open an overlay of this file: `v-model:open="open"`, or a computed over the ref (`get: () => !!token.value`). */
const overlayStates = memoize((file: ParsedFile): Set<string> => {
  const states = new Set<string>();
  if (!file.templateAst) return states;
  for (const { el } of findElements(file.templateAst, (e) => isTag(e, 'UModal', 'USlideover', 'UDrawer'))) {
    const open = directiveExp(getDirective(el, 'model', 'open')) ?? getProp(el, 'open')?.value;
    const name = open?.match(/^\s*(?:!!\s*)?([\w$]+)\s*$/)?.[1];
    if (!name) continue;
    states.add(name);
    for (const block of file.scripts) {
      const computed = new RegExp(`\\bconst\\s+${name.replace(/\$/g, '\\$')}\\s*=\\s*computed(?:<[^(=]*>)?\\(\\s*(?:\\{\\s*get:?\\s*)?\\(\\)\\s*=>\\s*(?:!!\\s*|Boolean\\(\\s*)?([\\w$]+)\\.value\\b`).exec(block.content);
      if (computed) states.add(computed[1]);
    }
  }
  return states;
});

/**
 * The click changes the screen before anything is awaited, so a second click is not possible and the next screen is the
 * feedback:
 * - it opens a modal over the button (`token.value = row` with `<UModal v-model:open="tokenOpen">`), or
 * - it leaves the step the button is part of (`step.value = 'creating'` inside `v-else-if="step === 'setup'"`).
 */
function leavesButtonBehind(file: ParsedFile, handler: string | undefined, chain: ElementNode[]): boolean {
  const name = plainCallName(handler ?? '');
  const fn = name ? functionsOf(file).get(name) : undefined;
  if (!fn) return false;
  const conditions = chain.flatMap((e) => ['if', 'else-if'].map((d) => directiveExp(getDirective(e, d)) ?? ''));
  for (const [state, value] of assignedBeforeAwait(fn)) {
    if (overlayStates(file).has(state) && !isOff(value)) return true;
    const ref = state.replace(/\$/g, '\\$');
    const next = value.type === 'StringLiteral' ? value.value : undefined;
    const step = new RegExp(`^\\s*${ref}\\s*===\\s*(['"])([^'"]*)\\1\\s*$`);
    if (next !== undefined && conditions.some((c) => step.test(c) && step.exec(c)![2] !== next)) return true;
    if (value.type === 'BooleanLiteral' && value.value && conditions.some((c) => new RegExp(`^\\s*!\\s*${ref}\\s*$`).test(c))) return true;
  }
  return false;
}

export const pendingUiFeedbackRule: Rule = {
  id: ID,
  name: 'Async Buttons Show Pending State',
  category: 'states',
  kind: 'check',
  weight: 8,
  description:
    'Buttons that trigger async work (click handlers or a UForm async @submit) should use loading-auto or :loading to prevent double submits.',
  check: (ctx: AuditContext): RuleResult => {
    const violations: RuleViolation[] = [];
    let candidates = 0;
    const fix = 'Add loading-auto (Nuxt UI tracks the promise for you) or bind :loading to a pending flag.';

    for (const file of templateFiles(ctx.vueFiles)) {
      const asyncNames = asyncFunctionNames(file, { awaitingOnly: true });

      for (const { el, ancestors } of findElements(file.templateAst, (e) => isTag(e, 'UButton'))) {
        const handler = directiveExp(getEvent(el, 'click'));
        if (!callsAsync(handler, asyncNames)) continue;
        candidates++;
        if (!showsPending(el, true) && !leavesButtonBehind(file, handler, [el, ...ancestors])) violations.push(elementViolation(file, el, fix));
      }

      for (const { el: form } of findElements(file.templateAst, (e) => isTag(e, 'UForm'))) {
        if (!callsAsync(directiveExp(getEvent(form, 'submit')), asyncNames)) continue;
        if (showsPending(form)) continue; // e.g. :disabled on the form
        for (const { el } of findElements(form, (e) => isTag(e, 'UButton') && getStaticProp(e, 'type') === 'submit')) {
          candidates++;
          if (!showsPending(el, true)) violations.push(elementViolation(file, el, fix));
        }
      }
    }

    if (candidates === 0) return notApplicable(ID);
    return result(ID, violations, 'medium');
  },
};
