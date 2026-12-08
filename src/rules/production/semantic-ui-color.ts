import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import { findElements, getProp, normalizeTag, templateFiles } from '../../core/template.js';
import { elementViolation, notApplicable, result } from '../helpers.js';

const ID = 'PRODUCTION_006';

export const RAW_COLOR_MAP: Record<string, string> = {
  red: 'error',
  rose: 'error',
  green: 'success',
  emerald: 'success',
  lime: 'success',
  teal: 'success',
  yellow: 'warning',
  amber: 'warning',
  orange: 'warning',
  blue: 'info',
  sky: 'info',
  cyan: 'info',
  gray: 'neutral',
  grey: 'neutral',
  zinc: 'neutral',
  slate: 'neutral',
  stone: 'neutral',
  white: 'neutral',
  black: 'neutral',
  indigo: 'primary',
  violet: 'primary',
  purple: 'primary',
  fuchsia: 'primary',
  pink: 'primary',
};

/**
 * Color aliases the project registers itself: `ui: { theme: { colors: ['gray', 'tertiary'] } }` in nuxt.config,
 * or the same option passed to the @nuxt/ui Vite plugin. Such a name is a semantic alias there, not a raw palette.
 */
function registeredColors(ctx: AuditContext): Set<string> {
  const names = new Set<string>();
  const configs = ctx.tsFiles.filter((f) => /^(nuxt|vite)\.config\.(ts|js|mjs|cjs|mts)$/.test(f.relativePath));
  for (const f of configs) {
    for (const m of f.content.matchAll(/\btheme\s*:\s*\{[^{}]*?\bcolors\s*:\s*\[([^\]]*)\]/g)) {
      for (const c of m[1].matchAll(/(['"`])([\w-]+)\1/g)) names.add(c[2].toLowerCase());
    }
  }
  return names;
}

export const semanticUiColorRule: Rule = {
  id: ID,
  name: 'Semantic Nuxt UI Color Props',
  category: 'production',
  kind: 'check',
  minNuxtUi: 3,
  weight: 6,
  description: 'Nuxt UI v3/v4 color props use semantic aliases (primary, secondary, success, info, warning, error, neutral) instead of raw Tailwind palette names.',
  check: (ctx: AuditContext): RuleResult => {
    const violations: RuleViolation[] = [];
    let staticColors = 0;
    const custom = registeredColors(ctx);

    for (const file of templateFiles(ctx.vueFiles)) {
      for (const { el } of findElements(file.templateAst, (e) => /^U[A-Z]/.test(normalizeTag(e.tag)))) {
        const prop = getProp(el, 'color');
        if (!prop || prop.kind !== 'static') continue;
        staticColors++;
        const raw = (prop.value ?? '').trim().toLowerCase();
        const mapped = RAW_COLOR_MAP[raw];
        if (!mapped || custom.has(raw)) continue;
        violations.push(
          elementViolation(
            file,
            el,
            `Use semantic color="${mapped}" instead of raw Tailwind color="${prop.value ?? raw}".`,
            `color="${prop.value ?? raw}"`
          )
        );
      }
    }

    if (staticColors === 0) return notApplicable(ID);
    return result(ID, violations, 'high');
  },
};
