import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import type { ElementNode } from '../../core/template.js';
import { findElements, getProp, getStaticProp, hasEvent, hasProp, hasSpreadProps, isTag, templateFiles } from '../../core/template.js';
import { scriptSource } from '../../core/script.js';
import { elementViolation, isNonProductionFile, notApplicable, result } from '../helpers.js';

const ID = 'FORMS_001';

const stripComments = (source: string): string => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

/** The form's template ref is passed to a function: `handleError(error, form)` maps server errors with a shared helper. */
function refPassedToCall(form: ElementNode, script: string): boolean {
  const ref = getStaticProp(form, 'ref');
  if (!ref || !/^[A-Za-z_$][\w$]*$/.test(ref)) return false;
  const name = ref.replace(/\$/g, '\\$');
  // A call, not `if (form.value)` / `while (…)` / a `function save(form)` declaration.
  const call = new RegExp(`(?<![\\w$.])(?!(?:if|while|for|switch|catch|return|typeof|await)\\b)([A-Za-z_$][\\w$.]*)\\s*\\((?:[^()]*,)?\\s*${name}(?:\\.value)?\\s*[,)]`, 'g');
  for (const m of script.matchAll(call)) {
    if (!new RegExp(`\\bfunction\\s+${m[1].replace(/\$/g, '\\$')}\\s*$`).test(script.slice(0, m.index + m[1].length))) return true;
  }
  return false;
}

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

    // A project helper that maps server errors onto a form it is given (`setErrors` in a composable or util).
    const sharedSetErrors = ctx.tsFiles
      .filter((f) => !isNonProductionFile(f.relativePath))
      .some((f) => /\.setErrors\s*\(/.test(stripComments(scriptSource(f))));

    for (const file of templateFiles(ctx.vueFiles)) {
      const script = stripComments(scriptSource(file));
      // Errors from the server mapped onto fields (form.setErrors(…)) are validation too, e.g. Laravel 422 responses.
      const serverValidated = /\.setErrors\s*\(/.test(script);
      for (const { el } of findElements(file.templateAst, (e) => isTag(e, 'UForm'))) {
        forms++;
        if (hasSpreadProps(el) || hasProp(el, 'schema', 'validate')) continue;
        if (serverValidated || !isSubmittable(el) || showsFieldErrors(el)) continue;
        if (sharedSetErrors && refPassedToCall(el, script)) continue;
        violations.push(
          elementViolation(file, el, 'Add :schema="schema" (Zod/Valibot/Yup/Joi or any Standard Schema) or a :validate function to <UForm>.')
        );
      }
    }

    if (forms === 0) return notApplicable(ID);
    return result(ID, violations, 'high');
  },
};
