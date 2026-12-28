import type { AuditContext, ParsedFile } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import type { Node } from '@babel/types';
import type { ElementNode } from '../../core/template.js';
import { findElements, getProp, hasProp, isTag, slotName, templateFiles } from '../../core/template.js';
import { getScriptAst, walkAst } from '../../core/script.js';
import { formFieldHasLabel } from './shared.js';
import { elementViolation, notApplicable, result } from '../helpers.js';

const ID = 'FORMS_004';

/** What a field says next to its label: the label and hint props and the #label and #hint slots. */
function labelSource(field: ElementNode): string {
  const slots = field.children.filter((c) => c.type === 1 && ['label', 'hint'].includes(slotName(c as ElementNode) ?? ''));
  return [getProp(field, 'label')?.value, getProp(field, 'hint')?.value, ...slots.map((s) => s.loc.source)].join(' ');
}

/** `label="Notes (optional)"`, `hint="Optional"`, `:hint="t('common.optional')"`. */
const saysOptional = (field: ElementNode) => /optional/i.test(labelSource(field));
/** The asterisk is written by hand: `label="Name *"` or `<span class="text-error">*</span>` in the #label slot. */
const drawsAsterisk = (field: ElementNode) =>
  /\*\s*$/.test(getProp(field, 'label')?.kind === 'static' ? (getProp(field, 'label')!.value ?? '') : '') || />\s*\*\s*</.test(labelSource(field));

/** Zod steps that keep an empty string valid; any other (`min`, `email`, `regex`, `refine`, …) may reject it. */
const EMPTY_STAYS_VALID = new Set(['max', 'trim', 'toLowerCase', 'toUpperCase', 'normalize', 'describe', 'meta', 'nullable']);
const NOT_REQUIRED = new Set(['optional', 'nullish', 'default', 'catch', 'prefault']);

/** Whether an empty form field passes this zod type: `z.string().max(50)`, `z.boolean()`, `z.array(x)`, `….optional()`. */
function acceptsEmpty(type: Node): boolean {
  const steps: string[] = [];
  let n: any = type;
  while (n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && n.callee.property.type === 'Identifier') {
    const name: string = n.callee.property.name;
    if (n.callee.object.type === 'Identifier') {
      if (n.callee.object.name !== 'z') return false;
      if (steps.some((s) => NOT_REQUIRED.has(s))) return true;
      if (name === 'boolean') return steps.length === 0;
      // z.string('Name is required') and z.string({ error }) announce a required field.
      if (name === 'string') return n.arguments.length === 0 && steps.every((s) => EMPTY_STAYS_VALID.has(s));
      return name === 'array' && steps.every((s) => EMPTY_STAYS_VALID.has(s));
    }
    steps.push(name);
    n = n.callee.object;
  }
  return false;
}

/** The form's zod schema is written in this file and lets every field stay empty, so there is nothing to mark. */
function nothingRequired(file: ParsedFile, schema: string | undefined): boolean {
  if (!schema || !/^[\w$]+$/.test(schema)) return false;
  let shape: Node | undefined;
  const startsUndefined = new Set<string>();
  for (const block of file.scripts) {
    const ast = getScriptAst(block);
    if (!ast) continue;
    walkAst(ast, (n) => {
      if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && n.id.name === schema && n.init?.type === 'CallExpression') {
        const { callee, arguments: args } = n.init;
        const isObject = callee.type === 'MemberExpression' && callee.object.type === 'Identifier' && callee.object.name === 'z' && callee.property.type === 'Identifier' && callee.property.name === 'object';
        if (isObject) shape = args[0] as Node;
      }
      // const state = reactive({ title: undefined }): z.string() rejects a field nobody typed in.
      if (n.type === 'ObjectProperty' && n.key.type === 'Identifier' && n.value.type === 'Identifier' && n.value.name === 'undefined') startsUndefined.add(n.key.name);
    });
  }
  if (shape?.type !== 'ObjectExpression' || shape.properties.length === 0) return false;
  return shape.properties.every(
    (p) => p.type === 'ObjectProperty' && p.key.type === 'Identifier' && !startsUndefined.has(p.key.name) && acceptsEmpty(p.value as Node)
  );
}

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
        if (fields.every(({ el }) => saysOptional(el))) continue; // also when there is no labeled field
        if (fields.some(({ el }) => hasProp(el, 'required') || drawsAsterisk(el))) continue;
        if (nothingRequired(file, getProp(form, 'schema')?.value)) continue;
        violations.push(
          elementViolation(file, form, 'Add the required prop to mandatory <UFormField>s; Nuxt UI renders the asterisk for you.')
        );
      }
    }

    if (validatedForms === 0) return notApplicable(ID);
    return result(ID, violations, 'low');
  },
};
