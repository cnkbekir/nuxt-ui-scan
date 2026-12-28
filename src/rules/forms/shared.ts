import type { ElementNode } from '../../core/template.js';
import {
  classText,
  directiveExp,
  findElements,
  getDirective,
  getProp,
  getStaticProp,
  hasProp,
  hasSlot,
  hasSpreadProps,
  isTag,
  normalizeTag,
  templateFiles,
} from '../../core/template.js';
import type { RootNode } from '@vue/compiler-dom';
import type { AuditContext, ParsedFile } from '../../types/context.js';
import { memoize } from '../../core/script.js';
import { componentNames } from '../helpers.js';

export const TEXT_INPUT_TAGS = [
  'UInput',
  'UTextarea',
  'USelect',
  'USelectMenu',
  'UInputMenu',
  'UInputNumber',
  'UInputTags',
  'UPinInput',
  'UInputDate',
  'UInputTime',
  'input',
  'textarea',
  'select',
];
/** Their `placeholder` prop is a date/time value that seeds the segments, not hint text. */
export const SEGMENTED_INPUT_TAGS = ['UInputDate', 'UInputTime'];
export const TOGGLE_INPUT_TAGS = ['UCheckbox', 'USwitch', 'URadioGroup', 'UCheckboxGroup'];

const NON_LABELABLE_INPUT_TYPES = new Set(['hidden', 'submit', 'button', 'reset', 'image']);

export function isFormControl(el: ElementNode): boolean {
  if (!isTag(el, ...TEXT_INPUT_TAGS, ...TOGGLE_INPUT_TAGS)) return false;
  if (el.tag === 'input') {
    const type = getStaticProp(el, 'type');
    if (type && NON_LABELABLE_INPUT_TYPES.has(type)) return false;
    if (type === 'file' && (hasProp(el, 'hidden') || /\b(hidden|sr-only)\b/.test(classText(el)))) return false;
  }
  return true;
}

/** Key for an id/for prop: static values and bound expressions (`:for="id"` from useId()) match separately. */
function idKey(el: ElementNode, name: string): string | undefined {
  const p = getProp(el, name);
  if (!p?.value) return undefined;
  return p.kind === 'static' ? `static:${p.value}` : `bound:${p.value.replace(/\s+/g, '')}`;
}

/** Collects ids referenced by `<label for="…">` / `<label :for="…">` (or a `<ULabel>` / `<Label>` component) in a template. */
export function labelTargets(root: RootNode): Set<string> {
  const ids = new Set<string>();
  for (const { el } of findElements(root, (e) => isTag(e, 'label', 'ULabel', 'Label'))) {
    const target = idKey(el, 'for');
    if (target) ids.add(target);
  }
  return ids;
}

function nearestFormField(ancestors: ElementNode[]): ElementNode | undefined {
  for (let i = ancestors.length - 1; i >= 0; i--) {
    if (isTag(ancestors[i], 'UFormField', 'UFormGroup')) return ancestors[i];
  }
  return undefined;
}

export function formFieldHasLabel(field: ElementNode): boolean {
  return hasSpreadProps(field) || hasProp(field, 'label', 'aria-label') || hasSlot(field, 'label');
}

/**
 * Whether a form control has an accessible name from its own props,
 * an enclosing labeled <UFormField>, a wrapping <label>, or <label for="id">.
 */
/**
 * Project or library field wrappers that render the <label> themselves: <input-wrapper>, <FormField>,
 * <el-form-item label>, <n-form-item>, <a-form-item>. Matched by name, and only when a label is passed in.
 */
const FIELD_WRAPPER = /^[\w-]*(input|form|field)[\w-]*?(wrapper|field|item|group|control)$/i;
/** Nuxt UI components (UFormField is handled separately); case-sensitive on purpose. */
const NUXT_UI_TAG = /^U[A-Z]/;

function labeledFieldWrapper(ancestors: ElementNode[]): boolean {
  for (let i = ancestors.length - 1; i >= 0; i--) {
    const a = ancestors[i];
    if (NUXT_UI_TAG.test(a.tag) || !FIELD_WRAPPER.test(a.tag) || /^(input|select|textarea|fieldset)$/.test(a.tag)) continue;
    if (!hasProp(a, 'label') && !hasSlot(a, 'label')) continue; // an unlabeled inner wrapper: keep looking outward
    // One label names one control: a labeled group around several inputs does not label each of them.
    return findElements(a, (e) => e !== a && isFormControl(e)).length === 1;
  }
  return false;
}

export function hasAccessibleLabel(el: ElementNode, ancestors: ElementNode[], labelIds: Set<string>): boolean {
  if (hasSpreadProps(el)) return true;
  // A purely visual control (a switch mirroring its parent button's state) hidden from assistive tech and the tab order.
  if (getStaticProp(el, 'aria-hidden') === 'true' && getStaticProp(el, 'tabindex') === '-1') return true;
  if (hasProp(el, 'aria-label', 'aria-labelledby')) return true;
  if (isTag(el, ...TOGGLE_INPUT_TAGS) && (hasProp(el, 'label', 'legend') || hasSlot(el, 'label') || hasSlot(el, 'legend'))) {
    return true;
  }
  if (ancestors.some((a) => a.tag === 'label')) return true;
  const id = idKey(el, 'id');
  if (id && labelIds.has(id)) return true;
  const field = nearestFormField(ancestors);
  if (field) return formFieldHasLabel(field);
  return labeledFieldWrapper(ancestors);
}

/** Every component used in a template, by tag, with whether that use has an accessible name. */
const componentUses = memoize((file: ParsedFile): Array<{ tag: string; labeled: boolean }> => {
  if (!file.templateAst) return [];
  const labelIds = labelTargets(file.templateAst);
  return findElements(file.templateAst, (e) => /[A-Z-]/.test(e.tag)).map(({ el, ancestors }) => ({
    tag: normalizeTag(el.tag),
    labeled: hasAccessibleLabel(el, ancestors, labelIds),
  }));
});

/** Every identifier-like word in a file's scripts. File names are looked up here and never become part of a pattern. */
const scriptWords = memoize((file: ParsedFile): Set<string> => new Set(file.scripts.flatMap((b) => b.content.match(/[\w$]+/g) ?? [])));

/** `:model-value="modelValue"` or `v-model="model"`: the control edits the value its component was given. */
function editsCallerValue(el: ElementNode, script: string): boolean {
  if (/^(props\.)?modelValue$/.test(getProp(el, 'model-value')?.value ?? '')) return true;
  const model = directiveExp(getDirective(el, 'model'));
  return Boolean(model && /^[\w$]+$/.test(model)) && new RegExp(`\\b${model!.replace(/\$/g, '\\$')}\\s*=\\s*defineModel\\b`).test(script);
}

/** `placeholder="What is happening?"`: the control knows what it asks for, so naming it is its own job as well. */
function writesOwnPlaceholder(el: ElementNode, script: string): boolean {
  const placeholder = getProp(el, 'placeholder');
  if (!placeholder?.value) return false;
  if (placeholder.kind === 'static') return true;
  // A fallback (`placeholder || 'Select an option'`) still lets the caller say what it is for.
  const name = /^(?:props\.)?([\w$]+)(?:\s*(?:\|\||\?\?)\s*[^|?]+)?$/.exec(placeholder.value)?.[1];
  return !name || new RegExp(`\\b(?:const|let)\\s+${name.replace(/\$/g, '\\$')}\\s*=`).test(script);
}

/**
 * A field component whose only root is this control (`<UCheckbox :model-value="modelValue" />`): `aria-label`, `id` and a
 * surrounding <UFormField> reach the control from where the component is used, so the label is looked for there. Every
 * use must have one. A component no template names counts when it edits the caller's value and is rendered elsewhere:
 * by the apps that install this package, or through `<component :is>` from a registry that names it.
 */
export function isLabeledByCallers(ctx: AuditContext, file: ParsedFile, el: ElementNode, ancestors: ElementNode[]): boolean {
  if (ancestors.length > 0 || !file.templateAst || getDirective(el, 'for')) return false;
  if (file.templateAst.children.filter((c) => c.type === 1).length !== 1) return false;
  // Pages and layouts are not used as components.
  if (/(^|\/)(pages|layouts)\//.test(file.relativePath)) return false;
  const script = file.scripts.map((b) => b.content).join('\n');
  if (/\binheritAttrs\s*:\s*false\b/.test(script)) return false;
  const names = new Set(componentNames(file));
  const uses = templateFiles(ctx.vueFiles).flatMap((f) => (f === file ? [] : componentUses(f).filter((u) => names.has(u.tag))));
  if (uses.length > 0) return uses.every((u) => u.labeled);
  const isNamed = (f: ParsedFile) => [...names].some((name) => scriptWords(f).has(name));
  const rendered = ctx.packageKind !== 'app' || [...ctx.vueFiles, ...ctx.tsFiles].some((f) => f !== file && isNamed(f));
  return rendered && editsCallerValue(el, script) && !writesOwnPlaceholder(el, script);
}
