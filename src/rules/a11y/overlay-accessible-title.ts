import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import { findElements, hasProp, hasSlot, hasSpreadProps, isTag, templateFiles } from '../../core/template.js';
import { elementViolation, notApplicable, result } from '../helpers.js';

const ID = 'A11Y_008';
const DIALOG_OVERLAYS = ['UModal', 'UDrawer', 'USlideover'];

export const overlayAccessibleTitleRule: Rule = {
  id: ID,
  name: 'Overlays Have Accessible Titles',
  category: 'accessibility',
  kind: 'check',
  minNuxtUi: 3,
  weight: 8,
  description: '<UModal>, <UDrawer> and <USlideover> require a title (or #title / #header / #content slot) for Reka UI DialogTitle accessibility.',
  check: (ctx: AuditContext): RuleResult => {
    const violations: RuleViolation[] = [];
    let overlays = 0;

    for (const file of templateFiles(ctx.vueFiles)) {
      for (const { el } of findElements(file.templateAst, (e) => isTag(e, ...DIALOG_OVERLAYS))) {
        overlays++;
        if (
          hasSpreadProps(el) ||
          hasProp(el, 'title', 'aria-label', 'aria-labelledby') ||
          hasSlot(el, 'title') ||
          hasSlot(el, 'header') ||
          hasSlot(el, 'content') ||
          // Reka UI's own <DialogTitle> (often inside <VisuallyHidden>) placed in the #body slot.
          findElements(el, (e, ancestors) => isTag(e, 'DialogTitle') && !ancestors.some((a) => a !== el && isTag(a, ...DIALOG_OVERLAYS))).length > 0
        ) {
          continue;
        }
        violations.push(
          elementViolation(
            file,
            el,
            'Reka UI requires an accessible dialog title. Add a title="…" prop (or a #title / #header slot).'
          )
        );
      }
    }

    if (overlays === 0) return notApplicable(ID);
    return result(ID, violations, 'high');
  },
};
