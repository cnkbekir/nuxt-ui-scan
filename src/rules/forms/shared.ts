import type { ElementNode } from '../../core/template.js';
import {
  classText,
  findElements,
  getProp,
  getStaticProp,
  hasProp,
  hasSlot,
  hasSpreadProps,
  isTag,
} from '../../core/template.js';
import type { RootNode } from '@vue/compiler-dom';

export const TEXT_INPUT_TAGS = [
  'UInput',
  'UTextarea',
  'USelect',
  'USelectMenu',
  'UInputMenu',
  'UInputNumber',
  'UInputTags',
  'UPinInput',
  'input',
  'textarea',
  'select',
];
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
export function hasAccessibleLabel(el: ElementNode, ancestors: ElementNode[], labelIds: Set<string>): boolean {
  if (hasSpreadProps(el)) return true;
  if (hasProp(el, 'aria-label', 'aria-labelledby')) return true;
  if (isTag(el, ...TOGGLE_INPUT_TAGS) && (hasProp(el, 'label', 'legend') || hasSlot(el, 'label') || hasSlot(el, 'legend'))) {
    return true;
  }
  if (ancestors.some((a) => a.tag === 'label')) return true;
  const id = idKey(el, 'id');
  if (id && labelIds.has(id)) return true;
  const field = nearestFormField(ancestors);
  return Boolean(field && formFieldHasLabel(field));
}
