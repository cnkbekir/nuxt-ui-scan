import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import { findElements, hasProp, templateFiles } from '../../core/template.js';
import { elementViolation, result } from '../helpers.js';
import { hasAccessibleLabel, isFormControl, isLabeledByCallers, labelTargets } from '../forms/shared.js';

const ID = 'A11Y_003';

export const formFieldLabelingRule: Rule = {
  id: ID,
  name: 'Form Controls Have Labels',
  category: 'accessibility',
  kind: 'check',
  weight: 10,
  description:
    'Form controls need an accessible name: a labeled <UFormField>, a <label>, or aria-label. (Controls that rely on a placeholder are reported by FORMS_006.)',
  check: (ctx: AuditContext): RuleResult => {
    const violations: RuleViolation[] = [];

    for (const file of templateFiles(ctx.vueFiles)) {
      const labelIds = labelTargets(file.templateAst);
      const controls = findElements(file.templateAst, (el) => isFormControl(el));
      for (const { el, ancestors } of controls) {
        if (hasProp(el, 'placeholder')) continue; // FORMS_006 owns placeholder-only controls
        if (hasAccessibleLabel(el, ancestors, labelIds) || isLabeledByCallers(ctx, file, el, ancestors)) continue;
        violations.push(
          elementViolation(
            file,
            el,
            'Wrap the control in <UFormField label="…"> or add aria-label so screen readers can announce it.'
          )
        );
      }
    }

    return result(ID, violations, 'high');
  },
};
