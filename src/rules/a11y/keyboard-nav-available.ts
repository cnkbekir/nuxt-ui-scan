import type { Node } from '@babel/types';
import type { AuditContext, ParsedFile } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import type { ElementNode } from '../../core/template.js';
import { classText, directiveExp, findElements, getDirective, getEvent, getProp, getStaticProp, hasEvent, hasProp, isTag, normalizeTag, templateFiles } from '../../core/template.js';
import { calleeName, getScriptAst, memoize, plainCallName, walkAst } from '../../core/script.js';
import { elementViolation, notApplicable, result } from '../helpers.js';

const ID = 'A11Y_007';

const STATIC_TAGS = new Set([
  'div', 'span', 'li', 'ul', 'ol', 'p', 'td', 'tr', 'th', 'img', 'i', 'section', 'article',
  'header', 'footer', 'aside', 'main', 'figure', 'svg', 'strong', 'em', 'small', 'dd', 'dt',
]);

const INTERACTIVE_TAGS = [
  'a', 'button', 'input', 'select', 'textarea', 'slot', 'UButton', 'ULink', 'NuxtLink', 'RouterLink',
  'UCheckbox', 'UCheckboxGroup', 'USwitch', 'URadioGroup', 'UInput', 'UTextarea', 'USelect', 'USelectMenu', 'UInputMenu',
  'UInputNumber', 'UInputTags', 'UInputDate', 'UInputTime', 'UInputRating', 'UPinInput', 'USlider', 'UColorPicker',
  'UFileUpload', 'UListbox', 'UToggle', 'UToggleGroup', 'UCalendar', 'UTabs', 'UPagination', 'UAccordion', 'UTree',
  'UNavigationMenu', 'UCommandPalette', 'UEditor',
];

const normalize = (exp: string) => exp.replace(/\s+/g, '');

/**
 * @click expressions that a keyboard-reachable control in the same template also runs. A clickable row or an
 * overlay `<div @click="copy">` next to `<UButton @click="copy">` is a mouse shortcut for an action keyboard users
 * already have.
 */
function keyboardReachableActions(root: Parameters<typeof findElements>[0]): Set<string> {
  const actions = new Set<string>();
  for (const { el } of findElements(root, (e) => isTag(e, ...INTERACTIVE_TAGS) || (hasProp(e, 'tabindex') && hasEvent(e, 'keydown', 'keyup')))) {
    if (getStaticProp(el, 'tabindex') === '-1' || getStaticProp(el, 'disabled') !== undefined) continue;
    const exp = directiveExp(getEvent(el, 'click'));
    if (exp) actions.add(normalize(exp));
  }
  return actions;
}

/** `focus = tab.id`, `selected = item`: the whole handler assigns one variable. Trimmed first, so the pattern stays linear. */
function assignment(handler: string | undefined): { state: string; value: string } | undefined {
  const code = (handler ?? '').trim().replace(/;$/, '').trimEnd();
  const [, state, value] = /^([\w$]+)(?:\.value)?\s*=(?!=)([^;]+)$/.exec(code) ?? [];
  return state ? { state, value: value.trim() } : undefined;
}

/**
 * State that a list of keyboard-reachable buttons sets, one value per button:
 * `<button v-for="tab in tabs" @click="focus = tab.id">`. Clicking a panel to set the same state is a shortcut for its tab.
 */
function stateSetByButtonList(root: Parameters<typeof findElements>[0]): Set<string> {
  const states = new Set<string>();
  for (const { el, ancestors } of findElements(root, (e) => isTag(e, 'button', 'UButton'))) {
    if (getStaticProp(el, 'tabindex') === '-1' || getStaticProp(el, 'disabled') !== undefined) continue;
    const { state, value } = assignment(directiveExp(getEvent(el, 'click'))) ?? {};
    if (!state || !value) continue;
    const aliases = [el, ...ancestors].flatMap((a) => directiveExp(getDirective(a, 'for'))?.split(/\s(?:in|of)\s/)[0].match(/[\w$]+/g) ?? []);
    if (aliases.includes(value.split('.')[0]) && /^[\w$.]+$/.test(value)) states.add(state);
  }
  return states;
}

/**
 * Functions the script hands to menu items with the entry they belong to: `{ label: 'View', onSelect: () => view(item) }`.
 * A literal argument (`open(item, 'fix')`, `select(null)`) makes it another action.
 */
const menuActions = memoize((file: ParsedFile): Map<string, number> => {
  const actions = new Map<string, number>();
  for (const block of file.scripts) {
    const ast = getScriptAst(block);
    if (!ast) continue;
    walkAst(ast, (n) => {
      if (n.type !== 'ObjectProperty' && n.type !== 'ObjectMethod') return;
      if (n.key.type !== 'Identifier' || !/^(onSelect|onClick|click)$/.test(n.key.name)) return;
      const fn = n.type === 'ObjectMethod' ? n : n.value;
      if (fn.type !== 'ArrowFunctionExpression' && fn.type !== 'FunctionExpression' && fn.type !== 'ObjectMethod') return;
      let call: Node | null | undefined = fn.body;
      if (call.type === 'BlockStatement') {
        const [only, more]: Node[] = call.body;
        call = more ? undefined : only?.type === 'ExpressionStatement' ? only.expression : only?.type === 'ReturnStatement' ? only.argument : undefined;
      }
      if (call?.type !== 'CallExpression') return;
      const name = calleeName(call);
      if (name && call.arguments.every((a) => a.type === 'Identifier' || a.type === 'MemberExpression')) actions.set(name, call.arguments.length);
    });
  }
  return actions;
});

/** `@click="view(item)"` on a row whose <UDropdownMenu> offers the same `view(item)` to keyboard users. */
function offeredInMenu(file: ParsedFile, handler: string, siblings: ElementNode | undefined): boolean {
  const name = plainCallName(handler);
  if (!name || !siblings || findElements(siblings, (e) => isTag(e, 'UDropdownMenu')).length === 0) return false;
  const args = handler.match(/\(([^()]*)\)\s*;?\s*$/)?.[1].trim() ?? '';
  return menuActions(file).get(name) === (args ? args.split(',').length : 0);
}

/**
 * A wrapper whose @click catches clicks bubbling from a real control inside it
 * (a slotted <UButton>, a card with a <NuxtLink>) is reachable through that control.
 */
function containsInteractive(el: ElementNode): boolean {
  return (
    findElements(
      el,
      (child) =>
        child !== el &&
        (isTag(child, ...INTERACTIVE_TAGS) || getStaticProp(child, 'tabindex') === '0') &&
        // A control with its own @click (often .stop) does not trigger the wrapper's action.
        !getEvent(child, 'click')
    ).length > 0
  );
}

function modifiers(dir: { modifiers?: Array<string | { content: string }> }): string[] {
  return (dir.modifiers ?? []).map((m) => (typeof m === 'string' ? m : m.content));
}

/** Options and tree items of a composite widget get keyboard support from their container (aria-activedescendant). */
const COMPOSITE_CHILD_ROLES = new Set(['option', 'treeitem']);

/**
 * Mouse-only conveniences that keyboard users get another way:
 * - `@click.self` or a `fixed inset-0` layer whose handler dismisses or deselects: a backdrop that closes the overlay
 *   it sits behind, or a canvas that clears the selection (Escape or a close button does the same from the keyboard).
 * - `@click.capture` around a component or control: it observes clicks on the content (analytics) and runs before
 *   them, so the action is the inner control's.
 */
/** A handler that dismisses or deselects: `closeModal`, `isOpen = false`, `setSelectedZone(null)`. */
const DISMISS_ACTION =
  /(?:^|[^A-Za-z])(close|hide|dismiss|deselect|unselect|clear|collapse)|[a-z](Close|Hide|Dismiss|Deselect|Unselect|Clear|Collapse)(?![a-z])|(?<![=!<>])=\s*(false|null|undefined)\b(?!\s*[=&|?])|\bset\w*\(\s*(null|undefined|false)\s*\)/;

/** A handler that does nothing but close: `close`, `close()`, `closeMenu()`, `open = false`. `close(); edit()` does more. */
const ONLY_DISMISS = /^\s*(?:(?:close|hide|dismiss)(?:Menu|Popover|Modal|Dropdown|Panel|Dialog|Drawer|Sidebar|Overlay|Tooltip)?\s*(?:\(\s*\))?|[\w$.]*(?:[oO]pen|[sS]how|[vV]isible|[eE]xpanded)\w*\s*=\s*false)\s*;?\s*$/;

/** Overlays that close on Escape: a click-to-dismiss inside them duplicates a keyboard path. */
const ESCAPABLE_OVERLAYS = ['UPopover', 'UModal', 'USlideover', 'UDrawer', 'UTooltip', 'UContextMenu', 'UDropdownMenu'];

function isMouseOnlyConvenience(
  el: ElementNode,
  click: Parameters<typeof modifiers>[0] & { exp?: unknown },
  ancestors: ElementNode[] = []
): boolean {
  const mods = modifiers(click);
  const dismisses = DISMISS_ACTION.test(directiveExp(click as any) ?? '');
  if (mods.includes('self') && dismisses) return true;
  const escapable = (a: ElementNode) => ESCAPABLE_OVERLAYS.includes(normalizeTag(a.tag)) && getProp(a, 'dismissible')?.kind !== 'bound' && getStaticProp(a, 'dismissible') !== 'false';
  if (ONLY_DISMISS.test(directiveExp(click as any) ?? '') && ancestors.some(escapable)) {
    return true;
  }
  const cls = classText(el).split(/[\s'"`]+/);
  if (cls.includes('fixed') && cls.includes('inset-0') && dismisses) return true;
  if (mods.includes('capture')) {
    // A control, or a project component (which may render one); Nuxt UI display components (UIcon, UBadge) do not count.
    return (
      findElements(el, (c) => {
        if (c === el) return false;
        const tag = normalizeTag(c.tag).replace(/^Lazy(?=[A-Z])/, '');
        return INTERACTIVE_TAGS.includes(tag) || (/^[A-Z]/.test(tag) && !/^U[A-Z]/.test(tag));
      }).length > 0
    );
  }
  return false;
}

export const keyboardNavAvailableRule: Rule = {
  id: ID,
  name: 'Clickable Elements Are Keyboard Accessible',
  category: 'accessibility',
  kind: 'check',
  weight: 8,
  description:
    'Non-interactive elements (div, span, li, …) with @click must be focusable (tabindex) and respond to the keyboard (@keydown) — or be a <button>/<UButton>.',
  check: (ctx: AuditContext): RuleResult => {
    const files = templateFiles(ctx.vueFiles);
    if (files.length === 0) return notApplicable(ID);
    const violations: RuleViolation[] = [];

    for (const file of files) {
      const reachable = keyboardReachableActions(file.templateAst);
      const listed = stateSetByButtonList(file.templateAst);
      const offenders = findElements(file.templateAst, (el, ancestors) => {
        if (!STATIC_TAGS.has(el.tag)) return false;
        const click = getEvent(el, 'click');
        if (!click || !directiveExp(click)) return false; // `@click.stop` only stops propagation
        if (getStaticProp(el, 'aria-hidden') === 'true') return false;
        if (getDirective(el, 'html')) return false; // click delegation for injected HTML links
        if (COMPOSITE_CHILD_ROLES.has(getStaticProp(el, 'role') ?? '')) return false;
        if (isMouseOnlyConvenience(el, click as any, ancestors)) return false;
        if (containsInteractive(el)) return false;
        if (reachable.has(normalize(directiveExp(click)!))) return false;
        const state = assignment(directiveExp(click))?.state;
        if (state && listed.has(state)) return false;
        if (offeredInMenu(file, directiveExp(click)!, ancestors.at(-1))) return false;
        const focusable = hasProp(el, 'tabindex');
        const keyboard = hasEvent(el, 'keydown', 'keyup', 'keypress');
        return !(focusable && keyboard);
      });
      for (const { el } of offenders) {
        violations.push(
          elementViolation(
            file,
            el,
            'Use <UButton>/<button> instead, or add role="button", tabindex="0" and @keydown.enter/@keydown.space handlers.'
          )
        );
      }
    }

    return result(ID, violations, 'high');
  },
};
