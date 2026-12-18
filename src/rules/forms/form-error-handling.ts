import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import { findElements, hasEvent, hasProp, hasSpreadProps, isTag, normalizeTag, templateFiles } from '../../core/template.js';
import type { ParsedFile } from '../../types/context.js';
import { elementViolation, notApplicable, result } from '../helpers.js';

const ID = 'FORMS_002';

const surfacesErrors = (el: Parameters<typeof hasProp>[0]) => hasSpreadProps(el) || hasProp(el, 'name', 'error');

/**
 * Names a component file can be used under: its file name (`TemplatesFormText`) and, for Nuxt auto-imports, the
 * path below components/ joined with duplicate segments dropped (`components/templates/FormText.vue` → `TemplatesFormText`).
 */
function componentNames(file: ParsedFile): string[] {
  const base = file.relativePath.replace(/\.vue$/, '').split('/');
  const names = [normalizeTag(base[base.length - 1])];
  for (const i of new Set([base.indexOf('components'), base.lastIndexOf('components')])) {
    if (i < 0) continue;
    const parts = base.slice(i + 1).map((p) => normalizeTag(p.charAt(0).toUpperCase() + p.slice(1)));
    let joined = '';
    for (const part of parts) joined = joined && part.startsWith(joined) ? part : joined + part;
    names.push(joined);
  }
  return names;
}

/** Components whose own template has a <UFormField name="…"> (fields split out of the form's component). */
function fieldComponents(files: ParsedFile[]): Set<string> {
  const names = new Set<string>();
  for (const file of files) {
    if (!file.templateAst) continue;
    if (findElements(file.templateAst, (e) => isTag(e, 'UFormField', 'UFormGroup') && surfacesErrors(e)).length === 0) continue;
    for (const n of componentNames(file)) names.add(n);
  }
  return names;
}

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

    const files = templateFiles(ctx.vueFiles);
    const withFields = fieldComponents(files);

    for (const file of files) {
      for (const { el: form } of findElements(file.templateAst, (e) => isTag(e, 'UForm'))) {
        if (!hasProp(form, 'schema', 'validate')) continue;
        validatedForms++;
        if (hasSpreadProps(form) || hasEvent(form, 'error')) continue;

        const fields = findElements(form, (e) => isTag(e, 'UFormField', 'UFormGroup'));
        if (fields.some(({ el }) => surfacesErrors(el))) continue;
        // The fields live in child components: <UForm><TemplatesFormText /></UForm>.
        if (findElements(form, (e) => withFields.has(normalizeTag(e.tag).replace(/^Lazy(?=[A-Z])/, ''))).length > 0) continue;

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
