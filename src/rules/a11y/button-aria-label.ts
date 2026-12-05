import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import {
  findElements,
  getStaticProp,
  hasProp,
  hasSpreadProps,
  hasTextContent,
  isTag,
  normalizeTag,
  templateFiles,
} from '../../core/template.js';
import { elementViolation, result } from '../helpers.js';

const ID = 'A11Y_001';
const ICON_PROPS = ['icon', 'leading-icon', 'trailing-icon', 'avatar'];
const NAME_PROPS = ['aria-label', 'aria-labelledby', 'label', 'title'];
const ICON_TAGS = new Set(['UIcon', 'Icon', 'svg', 'NuxtIcon', 'img']);

export const buttonAriaLabelRule: Rule = {
  id: ID,
  name: 'Icon-only Buttons Have Accessible Names',
  category: 'accessibility',
  kind: 'check',
  weight: 10,
  description: 'Icon-only <UButton> and <button> elements must have an aria-label, label, or visible text.',
  check: (ctx: AuditContext): RuleResult => {
    const violations: RuleViolation[] = [];

    for (const file of templateFiles(ctx.vueFiles)) {
      const buttons = findElements(file.templateAst, (el) => isTag(el, 'UButton', 'button'));
      for (const { el } of buttons) {
        if (hasSpreadProps(el) || hasProp(el, ...NAME_PROPS)) continue;
        if (getStaticProp(el, 'aria-hidden') === 'true') continue;
        if (hasTextContent(el)) continue;

        if (isTag(el, 'UButton')) {
          if (!hasProp(el, ...ICON_PROPS) && el.children.length === 0) continue; // nothing rendered; not an icon button
        } else {
          const onlyIcons =
            el.children.length > 0 &&
            el.children.every((c: any) => c.type === 3 || (c.type === 2 && !c.content.trim()) || (c.type === 1 && ICON_TAGS.has(normalizeTag(c.tag))));
          if (!onlyIcons) continue;
        }

        violations.push(
          elementViolation(
            file,
            el,
            'Icon-only buttons are announced as "button" with no purpose. Add aria-label="…" (or a label prop / visible text).'
          )
        );
      }
    }

    return result(ID, violations, 'high');
  },
};
