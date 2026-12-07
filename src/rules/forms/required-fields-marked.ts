import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import { findElements, hasProp, isTag, templateFiles } from '../../core/template.js';
import { formFieldHasLabel } from './shared.js';
import { elementViolation, notApplicable, result } from '../helpers.js';

const ID = 'FORMS_004';

export const requiredFieldsMarkedRule: Rule = {
  id: ID,
  name: 'Required Fields Marked',
  category: 'forms',
  kind: 'suggestion',
  weight: 0,
  description: 'Suggests marking mandatory fields with <UFormField required> so users know what they must fill in.',
  check: (ctx: AuditContext): RuleResult => {
    const violations: RuleViolation[] = [];
    let validatedForms = 0;

    for (const file of templateFiles(ctx.vueFiles)) {
      for (const { el: form } of findElements(file.templateAst, (e) => isTag(e, 'UForm'))) {
        if (!hasProp(form, 'schema', 'validate')) continue;
        validatedForms++;
        // The asterisk is drawn next to the label, so unlabeled fields cannot show it.
        const fields = findElements(form, (e) => isTag(e, 'UFormField', 'UFormGroup') && formFieldHasLabel(e));
        if (fields.length === 0) continue;
        if (fields.some(({ el }) => hasProp(el, 'required'))) continue;
        violations.push(
          elementViolation(file, form, 'Add the required prop to mandatory <UFormField>s; Nuxt UI renders the asterisk for you.')
        );
      }
    }

    if (validatedForms === 0) return notApplicable(ID);
    return result(ID, violations, 'low');
  },
};
