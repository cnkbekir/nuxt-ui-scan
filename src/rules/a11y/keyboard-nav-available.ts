import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import type { ElementNode } from '../../core/template.js';
import { directiveExp, findElements, getDirective, getEvent, getStaticProp, hasEvent, hasProp, isTag, templateFiles } from '../../core/template.js';
import { elementViolation, notApplicable, result } from '../helpers.js';

const ID = 'A11Y_007';

const STATIC_TAGS = new Set([
  'div', 'span', 'li', 'ul', 'ol', 'p', 'td', 'tr', 'th', 'img', 'i', 'section', 'article',
  'header', 'footer', 'aside', 'main', 'figure', 'svg', 'strong', 'em', 'small', 'dd', 'dt',
]);

const INTERACTIVE_TAGS = ['a', 'button', 'input', 'select', 'textarea', 'slot', 'UButton', 'ULink', 'NuxtLink', 'RouterLink'];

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
      const offenders = findElements(file.templateAst, (el) => {
        if (!STATIC_TAGS.has(el.tag)) return false;
        const click = getEvent(el, 'click');
        if (!click || !directiveExp(click)) return false; // `@click.stop` only stops propagation
        if (getStaticProp(el, 'aria-hidden') === 'true') return false;
        if (getDirective(el, 'html')) return false; // click delegation for injected HTML links
        if (containsInteractive(el)) return false;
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
