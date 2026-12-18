import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import type { ElementNode } from '../../core/template.js';
import { findElements, getProp, getStaticProp, hasEvent, hasProp, hasSpreadProps, isTag, templateFiles } from '../../core/template.js';
import { scriptSource } from '../../core/script.js';
import { elementViolation, notApplicable, result } from '../helpers.js';

const ID = 'FORMS_001';

/** A form that is never submitted (no @submit, no submit button) is a layout container for live settings. */
function isSubmittable(form: ElementNode): boolean {
  if (hasEvent(form, 'submit')) return true;
  return (
    findElements(form, (e) =>
      (isTag(e, 'UButton') && (getStaticProp(e, 'type') === 'submit' || hasProp(e, 'type'))) ||
      (e.tag === 'button' && (getStaticProp(e, 'type') === 'submit' || (!hasProp(e, 'type') && !hasEvent(e, 'click')))) ||
      (e.tag === 'input' && getStaticProp(e, 'type') === 'submit')
    ).length > 0
  );
}

/**
 * Fields that show errors the app validated itself: `<UFormField :error="form.errors.email">` (Inertia useForm and
 * Laravel 422 responses, VeeValidate, a custom validator).
 */
function showsFieldErrors(form: ElementNode): boolean {
  return findElements(form, (e) => isTag(e, 'UFormField', 'UFormGroup') && getProp(e, 'error')?.kind === 'bound').length > 0;
}

export const uFormSchemaRule: Rule = {
  id: ID,
  name: 'UForm Has Validation',
  category: 'forms',
  kind: 'check',
  weight: 10,
  description: 'Every <UForm> should validate its state with a :schema (Zod, Valibot, Yup, …) or a :validate function.',
  check: (ctx: AuditContext): RuleResult => {
    const violations: RuleViolation[] = [];
    let forms = 0;

    for (const file of templateFiles(ctx.vueFiles)) {
      // Errors from the server mapped onto fields (form.setErrors(…)) are validation too, e.g. Laravel 422 responses.
      const serverValidated = /\.setErrors\s*\(/.test(scriptSource(file).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''));
      for (const { el } of findElements(file.templateAst, (e) => isTag(e, 'UForm'))) {
        forms++;
        if (hasSpreadProps(el) || hasProp(el, 'schema', 'validate')) continue;
        if (serverValidated || !isSubmittable(el) || showsFieldErrors(el)) continue;
        violations.push(
          elementViolation(file, el, 'Add :schema="schema" (Zod/Valibot/Yup/Joi or any Standard Schema) or a :validate function to <UForm>.')
        );
      }
    }

    if (forms === 0) return notApplicable(ID);
    return result(ID, violations, 'high');
  },
};
