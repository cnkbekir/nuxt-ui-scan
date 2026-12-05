import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult } from '../../types/rule.js';
import { notApplicable, pass, projectViolation, result, rootComponentPath } from '../helpers.js';

const ID = 'PRODUCTION_003';
const RESPONSIVE = /(^|[\s"'`])(sm|md|lg|xl|2xl):|@media|@container|@screen|useBreakpoints|useMediaQuery/;

export const responsiveLayoutPresentRule: Rule = {
  id: ID,
  name: 'Responsive Layout',
  category: 'production',
  kind: 'suggestion',
  weight: 0,
  description: 'Suggests responsive breakpoints (sm:/md:/lg:, media queries) so layouts adapt to small screens.',
  check: (ctx: AuditContext): RuleResult => {
    if (ctx.vueFiles.length === 0) return notApplicable(ID);
    if (ctx.vueFiles.some((f) => RESPONSIVE.test(f.content))) return pass(ID, 'medium');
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
