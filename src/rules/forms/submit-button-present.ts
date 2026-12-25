import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import type { ElementNode } from '../../core/template.js';
import { findElements, getProp, getStaticProp, hasEvent, hasSpreadProps, isTag, templateFiles } from '../../core/template.js';
import { scriptSource } from '../../core/script.js';
import { elementViolation, isNonProductionFile, notApplicable, result } from '../helpers.js';

const ID = 'FORMS_005';

function isSubmitControl(el: ElementNode): boolean {
  if (isTag(el, 'UButton')) return getStaticProp(el, 'type') === 'submit';
  if (el.tag === 'button') {
    const type = getStaticProp(el, 'type');
    return type === undefined || type === 'submit';
  }
  // <input type="submit">, or a wrapper around a button: <UiButton type="submit">.
  return (el.tag === 'input' || /[A-Z-]/.test(el.tag)) && getStaticProp(el, 'type') === 'submit';
}

/** `form="checkout"` and `:form="formId"` match `id="checkout"` and `:id="formId"` (bound ids by expression). */
function idKey(el: ElementNode, name: string): string | undefined {
  const p = getProp(el, name);
  if (!p || p.value === undefined) return undefined;
  return p.kind === 'static' ? `static:${p.value}` : `bound:${p.value.replace(/\s+/g, '')}`;
}

export const submitButtonPresentRule: Rule = {
  id: ID,
  name: 'Forms Can Be Submitted',
  category: 'forms',
  kind: 'check',
  weight: 8,
  description:
    'A <UForm> with @submit needs a submit control (type="submit") so Enter and the button work; a submit button without @submit does nothing.',
  check: (ctx: AuditContext): RuleResult => {
    const violations: RuleViolation[] = [];
    let forms = 0;

    const files = templateFiles(ctx.vueFiles);
    const externalFormIds = new Set(
      files.flatMap((f) => findElements(f.templateAst, (e) => idKey(e, 'form') !== undefined).map(({ el }) => idKey(el, 'form')!))
    );
    // A form with a template ref can be submitted by its parent or a composable (`formRef.value?.submit()`).
    const submitCalledSomewhere = [...ctx.vueFiles, ...ctx.tsFiles].filter((f) => !isNonProductionFile(f.relativePath)).some((f) => /\.submit\s*\(/.test(`${f.template ?? ''}\n${scriptSource(f)}`));

    for (const file of files) {
      const fileSource = `${file.template ?? ''}\n${scriptSource(file)}`;
      const programmaticSubmit = /\.submit\s*\(/.test(fileSource);

      for (const { el: form } of findElements(file.templateAst, (e) => isTag(e, 'UForm'))) {
        forms++;
        if (hasSpreadProps(form)) continue;
        const hasSubmitHandler = hasEvent(form, 'submit');
        const id = idKey(form, 'id');
        const hasSubmitControl =
          findElements(form, (e) => isSubmitControl(e)).length > 0 || (id !== undefined && externalFormIds.has(id));
        const submittedByRef = getProp(form, 'ref') !== undefined && submitCalledSomewhere;

        if (hasSubmitHandler && !hasSubmitControl && !programmaticSubmit && !submittedByRef) {
          violations.push(
            elementViolation(
              file,
              form,
              'No submit control found. Add <UButton type="submit"> inside the form (or form="id" on an external button) so Enter and clicks submit it.'
            )
          );
        } else if (!hasSubmitHandler && hasSubmitControl) {
          violations.push(
            elementViolation(file, form, 'The form has a submit button but no @submit handler, so submitting does nothing. Add @submit="onSubmit".')
          );
        }
      }
    }

    if (forms === 0) return notApplicable(ID);
    return result(ID, violations, 'medium');
  },
};
