import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import { findElements, hasProp, isTag, templateFiles } from '../../core/template.js';
import { elementViolation, result } from '../helpers.js';
import { hasAccessibleLabel, isFormControl, isLabeledByCallers, labelTargets, SEGMENTED_INPUT_TAGS } from './shared.js';

const ID = 'FORMS_006';

export const placeholderNotLabelRule: Rule = {
  id: ID,
  name: 'Placeholder Not Used As Label',
  category: 'forms',
  kind: 'check',
  weight: 8,
  description: 'Controls with a placeholder must still have a real label; placeholders disappear on input and are not reliable names.',
  check: (ctx: AuditContext): RuleResult => {
    const violations: RuleViolation[] = [];

    for (const file of templateFiles(ctx.vueFiles)) {
      const labelIds = labelTargets(file.templateAst);
      const controls = findElements(file.templateAst, (el) => isFormControl(el) && !isTag(el, ...SEGMENTED_INPUT_TAGS) && hasProp(el, 'placeholder'));
      for (const { el, ancestors } of controls) {
        if (hasAccessibleLabel(el, ancestors, labelIds) || isLabeledByCallers(ctx, file, el, ancestors)) continue;
        violations.push(
          elementViolation(
            file,
            el,
            'Do not use the placeholder as the label. Wrap it in <UFormField label="…"> or add aria-label.'
          )
        );
      }
    }

    return result(ID, violations, 'high');
  },
};
