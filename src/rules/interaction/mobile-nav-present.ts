import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult } from '../../types/rule.js';
import { findComponent } from '../../core/template.js';
import { elementViolation, notApplicable, pass, result } from '../helpers.js';

const ID = 'INTERACTION_003';

export const mobileNavPresentRule: Rule = {
  id: ID,
  name: 'Mobile Navigation',
  category: 'interaction',
  kind: 'suggestion',
  weight: 0,
  description: 'Suggests a mobile navigation pattern (UHeader, UDashboardSidebar, UDrawer, USlideover) when the app has navigation.',
  check: (ctx: AuditContext): RuleResult => {
    const nav = findComponent(ctx.vueFiles, ['nav', 'UNavigationMenu']);
    if (!nav) return notApplicable(ID);
    const mobile = findComponent(ctx.vueFiles, [
      'UHeader', // has a built-in mobile menu
      'UDashboardSidebar', // collapsible + mobile drawer
      'USidebar', // becomes a slideover below lg
      'UDashboardNavbar',
      'UDrawer',
      'USlideover',
    ]);
    if (mobile) return pass(ID, 'medium');
    return result(
      ID,
      [elementViolation(nav.file, nav.el, 'Use <UHeader> (built-in mobile menu) or put the navigation in a <USlideover>/<UDrawer> on small screens.')],
      'medium'
    );
  },
};
