import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import type { ElementNode } from '../../core/template.js';
import { findElements, getStaticProp, hasEvent, hasSpreadProps, isTag, templateFiles } from '../../core/template.js';
import { scriptSource } from '../../core/script.js';
import { elementViolation, notApplicable, result } from '../helpers.js';

const ID = 'FORMS_005';

function isSubmitControl(el: ElementNode): boolean {
  if (isTag(el, 'UButton')) return getStaticProp(el, 'type') === 'submit';
  if (el.tag === 'button') {
    const type = getStaticProp(el, 'type');
    return type === undefined || type === 'submit';
  }
  if (el.tag === 'input') return getStaticProp(el, 'type') === 'submit';
  return false;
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
      files.flatMap((f) =>
        findElements(f.templateAst, (e) => getStaticProp(e, 'form') !== undefined).map(({ el }) => getStaticProp(el, 'form')!)
      )
    );

    for (const file of files) {
      const fileSource = `${file.template ?? ''}\n${scriptSource(file)}`;
      const programmaticSubmit = /\.submit\s*\(/.test(fileSource);

      for (const { el: form } of findElements(file.templateAst, (e) => isTag(e, 'UForm'))) {
        forms++;
        if (hasSpreadProps(form)) continue;
        const hasSubmitHandler = hasEvent(form, 'submit');
        const id = getStaticProp(form, 'id');
        const hasSubmitControl =
          findElements(form, (e) => isSubmitControl(e)).length > 0 || (id !== undefined && externalFormIds.has(id));

        if (hasSubmitHandler && !hasSubmitControl && !programmaticSubmit) {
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
