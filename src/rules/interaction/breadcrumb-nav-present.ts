import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult } from '../../types/rule.js';
import { findComponent } from '../../core/template.js';
import { notApplicable, pass, projectViolation, result } from '../helpers.js';

const ID = 'INTERACTION_004';

export const breadcrumbNavPresentRule: Rule = {
  id: ID,
  name: 'Breadcrumbs For Nested Pages',
  category: 'interaction',
  kind: 'suggestion',
  weight: 0,
  description: 'Suggests <UBreadcrumb> when the app has nested routes (pages two or more levels deep).',
  check: (ctx: AuditContext): RuleResult => {
    const nested = ctx.vueFiles.filter((f) => /(^|\/)pages\/[^/]+\/[^/]+\/.+\.vue$/.test(f.relativePath));
    if (nested.length === 0) return notApplicable(ID);
    if (findComponent(ctx.vueFiles, ['UBreadcrumb'])) return pass(ID);
    return result(
      ID,
      [
        projectViolation(
          nested[0].filePath,
          `${nested.length} deeply nested page(s) but no <UBreadcrumb>.`,
          'Show the page hierarchy with <UBreadcrumb :items="items" /> on nested pages.'
        ),
      ],
      'low'
    );
  },
};
