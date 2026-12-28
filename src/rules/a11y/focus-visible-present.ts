import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import type { ElementNode } from '../../core/template.js';
import { classText, findElements, getProp, getStaticProp, normalizeTag, templateFiles } from '../../core/template.js';
import { scriptSource } from '../../core/script.js';
import { elementViolation, notApplicable, result } from '../helpers.js';

const ID = 'A11Y_006';

const OUTLINE_REMOVAL = /(?:^|[\s'"`])((?:[\w\-[\]&:.()]+:)?)(outline-none|outline-0|outline-hidden)(?=$|[\s'"`])/g;
/** Variants under which removing the outline also hides the focus ring: none, focus states, breakpoints, dark mode. */
const FOCUS_RELEVANT_VARIANT = /^(focus|focus-visible|dark|sm|md|lg|xl|2xl|max-\w+|min-\w+)$/;

/**
 * Whether the classes remove the outline while the element itself has focus. `peer-focus:outline-none`,
 * `hover:outline-none` or `group-focus:outline-none` change it only in other states and are left alone.
 */
function removesOutline(cls: string): boolean {
  for (const m of cls.matchAll(OUTLINE_REMOVAL)) {
    const variants = m[1] ? m[1].slice(0, -1).split(':') : [];
    if (variants.every((v) => FOCUS_RELEVANT_VARIANT.test(v))) return true;
  }
  return false;
}
// Ancestor styles that draw the indicator for a descendant: focus-within:*, has-focus-visible:*,
// has-[input:focus-visible]:* (Tailwind v4).
const ANCESTOR_FOCUS = /(focus-within:|has-focus(-visible)?:|has-\[[^\]]*:focus(-visible|-within)?\]:)/;
/** Utilities that remove or zero an indicator (Tailwind v3 `!x` and v4 `x!` important forms included). */
const REMOVAL_UTILITY = /^!?(outline-(none|0|hidden)|ring-0|inset-ring-0|border-0|border-none|shadow-none|bg-transparent|no-underline)!?$/;
const FOCUS_DRAWING_UTILITY = /^!?(ring|outline|border|shadow|bg-|underline|inset-ring)/;

/**
 * Whether a class draws a focus indicator: `focus-visible:ring-2`, `focus:border-primary`, `focus-within:…`.
 * `focus-visible:outline-none` removes the outline on focus instead, so it does not count.
 */
function restoresFocus(cls: string): boolean {
  for (const token of cls.split(/[\s'"`{},]+/)) {
    const parts = token.split(':');
    if (parts.length < 2) continue;
    const utility = parts[parts.length - 1];
    const variants = parts.slice(0, -1);
    if (REMOVAL_UTILITY.test(utility)) continue;
    if (variants.includes('focus-visible') || variants.includes('focus-within')) return true;
    // `group-has-focus-visible:underline` on the focused link itself (the group is its card): it styles this element
    // while it has keyboard focus.
    if (variants.some((v) => /^group-has-focus(-visible)?(\/[\w-]+)?$/.test(v)) && FOCUS_DRAWING_UTILITY.test(utility)) return true;
    if (variants.includes('focus') && FOCUS_DRAWING_UTILITY.test(utility)) return true;
  }
  return false;
}

/**
 * Class names that get a focus style from CSS: `.row:focus-visible { box-shadow: … }` in a global stylesheet or an
 * SFC `<style>` block, including `:has(.canvas:focus-visible)::after`. The indicator comes from CSS, not classes.
 */
const INDICATOR_PROPS = /^(outline|outline-color|outline-width|outline-style|box-shadow|border(-\w+)*|background(-color)?|text-decoration(-\w+)*)$/;

/**
 * Whether a declaration block draws something: `outline: 2px solid`, `box-shadow: 0 0 0 2px …` (not `none`/`0`),
 * or `@apply ring-2 …` with a drawing utility.
 */
function drawsIndicator(body: string): boolean {
  return body.split(';').some((decl) => {
    const apply = /^\s*@apply\s+(.*)$/s.exec(decl);
    if (apply) {
      return apply[1].split(/\s+/).some((token) => {
        // Only unconditional utilities (or dark:): `hover:ring-2` does not draw on focus.
        const parts = token.split(':');
        const utility = parts.pop() ?? '';
        if (parts.some((v) => v !== 'dark')) return false;
        if (/-offset\b|^bg-(no-repeat|repeat|cover|contain|fixed|local|scroll|center|clip|origin|none|blend)/.test(utility)) return false;
        return FOCUS_DRAWING_UTILITY.test(utility) && !REMOVAL_UTILITY.test(utility);
      });
    }
    const i = decl.indexOf(':');
    if (i < 0) return false;
    const prop = decl.slice(0, i).trim().toLowerCase();
    const value = decl.slice(i + 1).replace(/!important/, '').trim().toLowerCase();
    return INDICATOR_PROPS.test(prop) && value !== '' && !/^(none|0|0px|transparent|initial|unset|inherit)$/.test(value);
  });
}

function addFocusClasses(css: string, names: Set<string>): void {
  for (const rule of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const [, selectorList, body] = rule;
    if (!/:focus/.test(selectorList) || !drawsIndicator(body)) continue;
    for (const selector of selectorList.split(',')) {
      // Only classes in the compound that carries :focus (`.btn` in `.card .btn:focus-visible`).
      for (const m of selector.matchAll(/\.([A-Za-z_][\w-]*)(?=(?:[.#][\w-]+|\[[^\]]*\])*:focus)/g)) names.add(m[1]);
      // A lone `*:focus-visible`, `:focus-visible` or `button:focus-visible` styles every such element ('*', 'tag:button').
      // Scoped selectors (`.card button:focus-visible`, `[data-kb]:focus`) and :focus-within do not.
      const bare = /^(\*|[a-z][a-z0-9-]*)?:focus(-visible)?$/.exec(selector.trim());
      if (bare) names.add(!bare[1] || bare[1] === '*' ? '*' : `tag:${bare[1]}`);
    }
  }
}

/** Classes styled for focus by global CSS and non-scoped SFC <style> blocks (they apply to every component). */
function globalCssFocusClasses(ctx: AuditContext): Set<string> {
  const names = new Set<string>();
  for (const f of ctx.files) if (f.kind === 'css') addFocusClasses(f.content, names);
  for (const f of ctx.vueFiles) for (const s of f.descriptor?.styles ?? []) if (!s.scoped && !s.module) addFocusClasses(s.content, names);
  return names;
}

/** Classes styled for focus by this component's scoped / module <style> blocks. */
function localCssFocusClasses(file: { descriptor?: { styles?: Array<{ content: string; scoped?: boolean; module?: unknown }> } }): Set<string> {
  const names = new Set<string>();
  for (const s of file.descriptor?.styles ?? []) if (s.scoped || s.module) addFocusClasses(s.content, names);
  return names;
}

/** Native elements that never take focus unless given tabindex or contenteditable. */
const NON_FOCUSABLE_TAGS = new Set([
  'div', 'span', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'section', 'article', 'header', 'footer', 'main', 'nav', 'aside',
  'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'img', 'svg', 'label', 'form', 'fieldset', 'legend', 'table', 'thead', 'tbody', 'tr',
  'td', 'th', 'figure', 'figcaption', 'blockquote', 'pre', 'code', 'strong', 'em', 'small', 'b', 'i', 'hr',
]);

function cannotTakeFocus(el: ElementNode): boolean {
  if (!NON_FOCUSABLE_TAGS.has(el.tag)) return false;
  // tabindex / tabIndex / :tabindex, contenteditable / contentEditable, or a v-bind spread that may carry them.
  return !el.props.some((p: any) =>
    p.type === 6
      ? /^(tabindex|contenteditable)$/i.test(p.name)
      : p.type === 7 && p.name === 'bind' && (!p.arg || /^(tabindex|contenteditable)$/i.test(p.arg.content ?? ''))
  );
}

/** Static class tokens of an element (`class="a b"`). */
function staticClasses(el: ElementNode): string[] {
  return (getStaticProp(el, 'class') ?? '').split(/\s+/).filter(Boolean);
}

/** `group-focus-visible:ring-2` on a child draws the indicator for a `group` parent. */
const GROUP_FOCUS_TOKEN = /^group-focus(?:-visible|-within)?(?:\/([\w-]+))?$/;

/** Group names an element declares: `group` → '', `group/card` → 'card'. */
function groupNames(el: ElementNode): Set<string> {
  const names = new Set<string>();
  for (const c of (getStaticProp(el, 'class') ?? '').split(/\s+/)) {
    const m = /^group(?:\/([\w-]+))?$/.exec(c);
    if (m) names.add(m[1] ?? '');
  }
  return names;
}

/** A child draws the ring for this group: `group-focus-visible:ring-2` (or `group-focus-visible/name:` for `group/name`). */
function drawsFocusForGroup(el: ElementNode): boolean {
  const names = groupNames(el);
  if (names.size === 0) return false;
  return (
    findElements(el, (child) => {
      if (child === el) return false;
      for (const token of classText(child).split(/[\s'"`{},]+/)) {
        const parts = token.split(':');
        if (parts.length < 2) continue;
        const utility = parts[parts.length - 1];
        if (REMOVAL_UTILITY.test(utility) || !FOCUS_DRAWING_UTILITY.test(utility)) continue;
        for (const v of parts.slice(0, -1)) {
          const m = GROUP_FOCUS_TOKEN.exec(v);
          if (m && names.has(m[1] ?? '')) return true;
        }
      }
      return false;
    }).length > 0
  );
}

/** `:ui` slots that are never focused themselves, such as the sliding tab `indicator`. */
const DECORATIVE_UI_SLOT = /\bindicator\s*:\s*(['"`])[^'"`]*\1/g;

/**
 * `:ui` slots that Nuxt UI's own theme already styles with `focus:outline-none`: dialog and popover panels that
 * Reka UI focuses programmatically (focus then moves to a control inside), scroll viewports and the calendar grid.
 * Repeating or extending that class in `:ui` does not remove a focus indicator users rely on.
 */
const LIBRARY_FOCUS_SLOTS: Record<string, string[]> = {
  UModal: ['content'],
  USlideover: ['content'],
  UDrawer: ['content'],
  UPopover: ['content'],
  UCommandPalette: ['content', 'viewport'],
  UAccordion: ['content'],
  UListbox: ['content'],
  UCalendar: ['grid'],
  UCarousel: ['root'],
  USelectMenu: ['focusScope'],
  UToaster: ['viewport'],
  UContentNavigation: ['content'],
  UContentToc: ['content'],
};

/**
 * Reka UI panels (what shadcn-vue wraps): focused by script when they open, then focus moves to a control inside.
 * ToastViewport is the same region UToaster draws (`viewport` above): a hotkey focuses it to reach the toasts.
 * TabsContent and ScrollAreaViewport are left out: users tab to those.
 */
const REKA_PANEL =
  /^(?:(?:HoverCard|Popover|Dialog|AlertDialog|DropdownMenu|DropdownMenuSub|ContextMenu|ContextMenuSub|Menubar|MenubarSub|Select|Combobox|Tooltip)Content|ToastViewport)$/;
const isRekaPanel = (el: ElementNode, script: string): boolean =>
  REKA_PANEL.test(el.tag) && new RegExp(String.raw`import\s*\{[^}]*\b${el.tag}\b[^}]*\}\s*from\s*['"](?:reka-ui|radix-vue)['"]`).test(script);

/**
 * Nuxt UI fields that put `class` on a wrapper (their `root` slot) while the focusable control is styled through
 * `:ui="{ base }"`: an `outline-none` in `class` leaves the control's own focus ring alone. USelect, USelectMenu,
 * UInputDate and UInputTime put `class` on the control itself, and UInputTags' root is its field.
 */
const CLASS_ON_WRAPPER = new Set([
  'UInput', 'UTextarea', 'UInputNumber', 'UInputMenu', 'UPinInput', 'UCheckbox', 'USwitch', 'USlider', 'UColorPicker', 'UFileUpload',
]);

const outlineKeptByField = (el: ElementNode): boolean =>
  CLASS_ON_WRAPPER.has(normalizeTag(el.tag)) && !removesOutline(getProp(el, 'ui')?.value ?? '');

/** Class text of an element without the `:ui` slots that never carry its focus indicator. */
function focusRelevantClassText(el: ElementNode): string {
  let cls = classText(el).replace(DECORATIVE_UI_SLOT, '');
  const slots = LIBRARY_FOCUS_SLOTS[normalizeTag(el.tag)];
  if (slots) cls = cls.replace(new RegExp(`\\b(${slots.join('|')})\\s*:\\s*(['"\`])[^'"\`]*\\2`, 'g'), '');
  return cls;
}

export const focusVisiblePresentRule: Rule = {
  id: ID,
  name: 'Focus Indicator Not Removed',
  category: 'accessibility',
  kind: 'check',
  weight: 8,
  description: 'Elements that remove the outline (outline-none) must provide a replacement focus style (focus-visible:ring-*, etc.).',
  check: (ctx: AuditContext): RuleResult => {
    const files = templateFiles(ctx.vueFiles);
    if (files.length === 0) return notApplicable(ID);
    const violations: RuleViolation[] = [];

    const globalFocus = globalCssFocusClasses(ctx);

    for (const file of files) {
      const localFocus = localCssFocusClasses(file);
      const script = scriptSource(file);
      const offenders = findElements(file.templateAst, (el, ancestors) => {
        const cls = focusRelevantClassText(el);
        if (!removesOutline(cls) || restoresFocus(cls) || outlineKeptByField(el)) return false;
        // tabindex="-1" targets (skip-link destinations) only receive programmatic focus.
        if (getStaticProp(el, 'tabindex') === '-1') return false;
        if (cannotTakeFocus(el)) return false;
        if (isRekaPanel(el, script)) return false;
        if (staticClasses(el).some((c) => globalFocus.has(c) || localFocus.has(c))) return false;
        if (globalFocus.has('*') || localFocus.has('*') || globalFocus.has(`tag:${el.tag}`) || localFocus.has(`tag:${el.tag}`)) return false;
        if (drawsFocusForGroup(el)) return false;
        // A wrapper that styles focus of its descendants provides the indicator (common for search fields).
        return !ancestors.some((a) => ANCESTOR_FOCUS.test(classText(a)));
      });
      for (const { el } of offenders) {
        violations.push(
          elementViolation(
            file,
            el,
            'Keyboard users lose track of focus. Pair outline-none with a visible style, e.g. focus-visible:ring-2 focus-visible:ring-primary.'
          )
        );
      }
    }

    return result(ID, violations, 'high');
  },
};
