import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult } from '../../types/rule.js';
import { findComponent } from '../../core/template.js';
import { isBrowserExtension, notApplicable, pass, projectViolation, result, rootComponentPath } from '../helpers.js';

const ID = 'PRODUCTION_003';
/** Width queries in a stylesheet. `@media (prefers-color-scheme: dark)` or `print` says nothing about small screens. */
const RESPONSIVE_CSS = /@media[^{;]*\b(?:min-|max-)?(?:width|inline-size)\b|@container\b|@screen\b|@variant\s+(?:max-)?(?:sm|md|lg|xl|2xl)\b|(?:^|\s)(?:max-)?(?:sm|md|lg|xl|2xl):[\w[-]/;
const RESPONSIVE = /(^|[\s"'`])(sm|md|lg|xl|2xl):|@media|@container|@screen|useBreakpoints|useMediaQuery/;

const RESPONSIVE_COMPONENTS = [
  'UHeader',
  'UContainer',
  'UPageHero',
  'UPageSection',
  'UPageGrid',
  'UPageColumns',
  'UPageCTA',
  'UDashboardGroup',
  'UDashboardSidebar',
  'USidebar',
];

export const responsiveLayoutPresentRule: Rule = {
  id: ID,
  layerProvidable: true,
  name: 'Responsive Layout',
  category: 'production',
  kind: 'suggestion',
  weight: 0,
  description: 'Suggests responsive breakpoints (sm:/md:/lg:, media queries) so layouts adapt to small screens.',
  check: (ctx: AuditContext): RuleResult => {
    if (ctx.vueFiles.length === 0) return notApplicable(ID);
    // An extension's popup has a fixed size.
    if (isBrowserExtension(ctx)) return notApplicable(ID);
    if (ctx.vueFiles.some((f) => RESPONSIVE.test(f.content))) return pass(ID, 'medium');
    if (ctx.files.some((f) => f.kind === 'css' && RESPONSIVE_CSS.test(f.content))) return pass(ID, 'medium');
    // Nuxt UI layout components ship their own breakpoints (mobile menu, responsive grids and padding).
    if (findComponent(ctx.vueFiles, RESPONSIVE_COMPONENTS)) return pass(ID, 'medium');
    return result(
      ID,
      [
        projectViolation(
          rootComponentPath(ctx.vueFiles),
          'No responsive breakpoints found in any component.',
          'Use Tailwind breakpoint variants (e.g. grid-cols-1 md:grid-cols-3) or Nuxt UI layout components (UContainer, UPageGrid).'
        ),
      ],
      'medium'
    );
  },
};
