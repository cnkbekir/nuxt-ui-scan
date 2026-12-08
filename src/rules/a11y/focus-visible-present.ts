import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import { classText, findElements, getStaticProp, templateFiles } from '../../core/template.js';
import { elementViolation, notApplicable, result } from '../helpers.js';

const ID = 'A11Y_006';

const OUTLINE_REMOVAL = /(?:^|[\s'"`])((?:[\w\-[\]&:.()]+:)?)(outline-none|outline-0|outline-hidden)(?=$|[\s'"`])/g;
/** Variants under which removing the outline also hides the focus ring: none, focus states, breakpoints, dark mode. */
const FOCUS_RELEVANT_VARIANT = /^(focus|focus-visible|dark|sm|md|lg|xl|2xl|max-\w+|min-\w+)$/;

/**
 * Whether the classes remove the outline while the element itself has focus. `peer-focus:outline-none`,
 * `hover:outline-none` or `group-focus:outline-none` change it only in other states and are left alone.
 */
function removesOutline(cls: string): boolean {
  for (const m of cls.matchAll(OUTLINE_REMOVAL)) {
    const variants = m[1] ? m[1].slice(0, -1).split(':') : [];
    if (variants.every((v) => FOCUS_RELEVANT_VARIANT.test(v))) return true;
  }
  return false;
}
// Ancestor styles that draw the indicator for a descendant: focus-within:*, has-focus-visible:*,
// has-[input:focus-visible]:* (Tailwind v4).
const ANCESTOR_FOCUS = /(focus-within:|has-focus(-visible)?:|has-\[[^\]]*:focus(-visible|-within)?\]:)/;
const RESTORES_FOCUS = /(focus-visible:|focus:ring|focus:outline-(?!none|0|hidden)|focus:border|focus:shadow|focus-within:|focus:bg-|focus:underline)/;

export const focusVisiblePresentRule: Rule = {
  id: ID,
  name: 'Focus Indicator Not Removed',
  category: 'accessibility',
  kind: 'check',
  weight: 8,
  description: 'Elements that remove the outline (outline-none) must provide a replacement focus style (focus-visible:ring-*, etc.).',
  check: (ctx: AuditContext): RuleResult => {
    const files = templateFiles(ctx.vueFiles);
    if (files.length === 0) return notApplicable(ID);
    const violations: RuleViolation[] = [];

    for (const file of files) {
      const offenders = findElements(file.templateAst, (el, ancestors) => {
        const cls = classText(el);
        if (!removesOutline(cls) || RESTORES_FOCUS.test(cls)) return false;
        // tabindex="-1" targets (skip-link destinations) only receive programmatic focus.
        if (getStaticProp(el, 'tabindex') === '-1') return false;
        // A wrapper that styles focus of its descendants provides the indicator (common for search fields).
        return !ancestors.some((a) => ANCESTOR_FOCUS.test(classText(a)));
      });
      for (const { el } of offenders) {
        violations.push(
          elementViolation(
            file,
            el,
            'Keyboard users lose track of focus. Pair outline-none with a visible style, e.g. focus-visible:ring-2 focus-visible:ring-primary.'
          )
        );
      }
    }

    return result(ID, violations, 'high');
  },
};
