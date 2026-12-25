import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult } from '../../types/rule.js';
import type { RootNode } from '@vue/compiler-dom';
import type { ElementNode } from '../../core/template.js';
import { classText, findComponent, findElements, getProp, getStaticProp, isTag, templateFiles } from '../../core/template.js';
import { elementViolation, notApplicable, pass, result } from '../helpers.js';

const ID = 'INTERACTION_003';

/** A strip of links that scrolls on small screens. One that is hidden there still needs a replacement. */
const scrollsSideways = (classes: string) => /\boverflow-x-auto\b/.test(classes) && !/(?:^|[\s'"`])(?:max-\w+:)?hidden\b/.test(classes);

/** The first navigation that needs room: not footer links, a tab strip or a row that scrolls sideways. */
function firstSiteNav(ctx: AuditContext) {
  for (const file of templateFiles(ctx.vueFiles)) {
    if (/footer[^/]*\.vue$/i.test(file.relativePath)) continue;
    const [found] = findElements(
      file.templateAst,
      (e, ancestors) =>
        isTag(e, 'nav', 'UNavigationMenu') &&
        !ancestors.some((a) => isTag(a, 'footer', 'UFooter')) &&
        getStaticProp(e, 'role') !== 'tablist' &&
        !scrollsSideways(classText(e))
    );
    if (found) return { file, el: found.el };
  }
  return undefined;
}

/** A hand-made menu button for small screens next to the navigation: `<button class="lg:hidden" aria-label="Toggle menu">`. */
function hasMenuToggle(template: RootNode): boolean {
  const smallOnly = (e: ElementNode) => /(^|\s)(sm|md|lg|xl):hidden\b/.test(classText(e));
  return (
    findElements(
      template,
      (e, ancestors) =>
        isTag(e, 'button', 'UButton') &&
        !getProp(e, 'to') &&
        !getProp(e, 'href') &&
        /menu/i.test(e.loc.source) &&
        (smallOnly(e) || ancestors.some(smallOnly))
    ).length > 0
  );
}

export const mobileNavPresentRule: Rule = {
  id: ID,
  layerProvidable: true,
  name: 'Mobile Navigation',
  category: 'interaction',
  kind: 'suggestion',
  weight: 0,
  description: 'Suggests a mobile navigation pattern (UHeader, UDashboardSidebar, UDrawer, USlideover) when the app has navigation.',
  check: (ctx: AuditContext): RuleResult => {
    const nav = firstSiteNav(ctx);
    if (!nav) return notApplicable(ID);
    const mobile = findComponent(ctx.vueFiles, [
      'UHeader', // has a built-in mobile menu
      'UDashboardSidebar', // collapsible + mobile drawer
      'USidebar', // becomes a slideover below lg
      'UDashboardNavbar',
      'UDrawer',
      'USlideover',
    ]);
    if (mobile || hasMenuToggle(nav.file.templateAst)) return pass(ID, 'medium');
    return result(
      ID,
      [elementViolation(nav.file, nav.el, 'Use <UHeader> (built-in mobile menu) or put the navigation in a <USlideover>/<UDrawer> on small screens.')],
      'medium'
    );
  },
};
