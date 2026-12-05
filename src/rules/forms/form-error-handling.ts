import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import { findElements, hasEvent, hasProp, hasSpreadProps, isTag, templateFiles } from '../../core/template.js';
import { elementViolation, notApplicable, result } from '../helpers.js';

const ID = 'FORMS_002';

export const formErrorHandlingRule: Rule = {
  id: ID,
  name: 'Validation Errors Are Displayed',
  category: 'forms',
  kind: 'check',
  weight: 10,
  description:
    'A validated <UForm> must surface errors: Nuxt UI shows them on <UFormField name="…"> (matched by name) or via an @error handler.',
  check: (ctx: AuditContext): RuleResult => {
    const violations: RuleViolation[] = [];
    let validatedForms = 0;

    for (const file of templateFiles(ctx.vueFiles)) {
      for (const { el: form } of findElements(file.templateAst, (e) => isTag(e, 'UForm'))) {
        if (!hasProp(form, 'schema', 'validate')) continue;
        validatedForms++;
        if (hasSpreadProps(form) || hasEvent(form, 'error')) continue;

        const fields = findElements(form, (e) => isTag(e, 'UFormField', 'UFormGroup'));
        const surfacesErrors = fields.some(({ el }) => hasSpreadProps(el) || hasProp(el, 'name', 'error'));
        if (surfacesErrors) continue;

        violations.push(
          elementViolation(
            file,
            form,
            fields.length === 0
              ? 'Wrap inputs in <UFormField name="field"> so validation messages appear, or handle @error.'
              : 'None of the <UFormField> children has a name prop, so validation messages are never shown. Add name="field" matching the schema keys.'
          )
        );
      }
    }

    if (validatedForms === 0) return notApplicable(ID);
    return result(ID, violations, 'high');
  },
};
