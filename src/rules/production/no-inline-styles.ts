import type { AuditContext, ParsedFile } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import { findElements, getProp, templateFiles } from '../../core/template.js';
import { elementViolation, notApplicable, result } from '../helpers.js';

const ID = 'PRODUCTION_005';

// Words allowed around theme tokens in a gradient/color-mix value; anything else (red, #fff, 24px) is a hard-coded value.
const TOKEN_SAFE_WORDS = new Set([
  'radial-gradient', 'linear-gradient', 'conic-gradient', 'repeating-linear-gradient', 'repeating-radial-gradient',
  'color-mix', 'in', 'oklch', 'oklab', 'srgb', 'hsl', 'ellipse', 'circle', 'at', 'center', 'top', 'bottom', 'left', 'right',
  'to', 'transparent', 'currentcolor', 'closest-side', 'farthest-side', 'closest-corner', 'farthest-corner',
]);

function onlyThemeTokens(value: string): boolean {
  const rest = value.replace(/var\([^)]*\)/g, ' ').toLowerCase();
  const words = rest.split(/[\s,()/]+/).filter(Boolean);
  // The size of a gradient's dots and lines (`radial-gradient(var(--ui-border) 1px, transparent 1px)`) is part of the drawing.
  const size = GRADIENT.test(value) ? /^-?[\d.]+(%|deg|turn|px|r?em)?$/ : /^-?[\d.]+(%|deg|turn)?$/;
  return words.every((w) => TOKEN_SAFE_WORDS.has(w) || size.test(w));
}

const GRADIENT = /\bgradient\(/i;
/** Colors that follow the theme: a token, or the text color of the element. */
const THEME_COLOR = /var\(--|\bcurrentcolor\b/i;
/** Where a drawn background repeats and sits. They belong to the gradient next to them. */
const BACKGROUND_LAYOUT = /^background-(size|position|repeat)$/;

/**
 * Layout and rendering properties that have no Tailwind utility and never carry a color, so a class would only be
 * the same declaration in brackets (`[animation-delay:0.2s]`).
 */
const NO_UTILITY_PROPS = new Set([
  'animation-delay', 'grid-area', 'grid-template-areas', 'content-visibility', 'contain-intrinsic-size',
  'view-transition-name', 'anchor-name', 'position-anchor', 'zoom',
]);

/**
 * Custom properties (--x: …), declarations without a utility class (NO_UTILITY_PROPS) and declarations whose colors all come from theme tokens
 * (e.g. a radial-gradient over var(--ui-primary)) keep dark mode and theming intact.
 */
function isThemeSafe(style: string): boolean {
  const declarations = style
    .split(/;(?![^(]*\))/)
    .map((d) => d.trim())
    .filter(Boolean);
  const drawsGradient = declarations.some((d) => /^background(-image)?\s*:/i.test(d) && GRADIENT.test(d));
  return (
    declarations.length > 0 &&
    declarations.every((d) => {
      if (d.startsWith('--')) return true;
      const [prop = '', value = ''] = d.split(/:(.*)/s);
      const name = prop.trim().toLowerCase();
      if (NO_UTILITY_PROPS.has(name) || (drawsGradient && BACKGROUND_LAYOUT.test(name))) return true;
      return THEME_COLOR.test(value) && onlyThemeTokens(value);
    })
  );
}

/** The row height a virtual list calculates with: `style="height: 40px"` next to `useVirtualList(items, { itemHeight: 40 })`. */
function isVirtualRowHeight(file: ParsedFile, style: string): boolean {
  const px = /^\s*height\s*:\s*(\d+)px\s*;?\s*$/.exec(style)?.[1];
  return Boolean(px) && file.scripts.some((b) => /\buseVirtualList\b/.test(b.content) && new RegExp(`\\bitemHeight:\\s*${px}\\b`).test(b.content));
}

/**
 * A Vue Email template (it imports the components, not just render()): mail clients ignore stylesheets, so inline
 * styles are the only way to style it.
 */
function isEmailTemplate(file: ParsedFile): boolean {
  return file.scripts.some((b) => /import\s*\{[^}]*\b[A-Z][^}]*\}\s*from\s*['"](?:@vue-email\/components|vue-email)['"]/.test(b.content));
}

/** Inside an <svg> drawing, but not in HTML embedded through <foreignObject>. */
function inSvgArtwork(ancestors: Array<{ tag: string }>): boolean {
  for (let i = ancestors.length - 1; i >= 0; i--) {
    if (ancestors[i].tag === 'foreignObject') return false;
    if (ancestors[i].tag === 'svg') return true;
  }
  return false;
}

export const noInlineStylesRule: Rule = {
  id: ID,
  name: 'No Static Inline Styles',
  category: 'production',
  kind: 'check',
  weight: 5,
  description: 'Static style="…" attributes bypass the design system and dark mode; use utility classes or the ui prop. Dynamic :style is allowed.',
  check: (ctx: AuditContext): RuleResult => {
    const files = templateFiles(ctx.vueFiles);
    if (files.length === 0) return notApplicable(ID);
    const violations: RuleViolation[] = [];

    for (const file of files) {
      if (isEmailTemplate(file)) continue;
      // Shapes inside an <svg> carry their artwork's fills and strokes (often exported from a design tool).
      const styled = findElements(file.templateAst, (e, ancestors) => getProp(e, 'style')?.kind === 'static' && !inSvgArtwork(ancestors));
      for (const { el } of styled) {
        const style = getProp(el, 'style')!.value ?? '';
        if (isThemeSafe(style) || isVirtualRowHeight(file, style)) continue;
        violations.push(elementViolation(file, el, 'Replace the inline style with Tailwind classes (or the component ui prop).', `style="${style}"`));
      }
    }

    return result(ID, violations, 'high');
  },
};
