import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import { classText, findElements, templateFiles } from '../../core/template.js';
import { elementViolation, notApplicable, result } from '../helpers.js';

const ID = 'A11Y_006';

const REMOVES_OUTLINE = /(^|[\s'"`:])(outline-none|outline-0|outline-hidden)(?=$|[\s'"`])/;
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
        if (!REMOVES_OUTLINE.test(cls) || RESTORES_FOCUS.test(cls)) return false;
        // A wrapper with focus-within:* styles provides the indicator (common for search fields).
        return !ancestors.some((a) => /focus-within:/.test(classText(a)));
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
