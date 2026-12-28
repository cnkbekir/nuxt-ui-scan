import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult } from '../../types/rule.js';
import type { RootNode } from '@vue/compiler-dom';
import type { ElementNode } from '../../core/template.js';
import { classText, directiveExp, findComponent, findElements, getDirective, getProp, getStaticProp, isTag, templateFiles } from '../../core/template.js';
import { elementViolation, notApplicable, pass, result } from '../helpers.js';

const ID = 'INTERACTION_003';

/** A strip of links that scrolls on small screens. One that is hidden there still needs a replacement. */
const scrollsSideways = (classes: string) => /\boverflow-x-auto\b/.test(classes) && !/(?:^|[\s'"`])(?:max-\w+:)?hidden\b/.test(classes);

const HIDDEN_ON_SMALL = /(?:^|[\s'"`])(?:max-\w+:)?hidden\b/;
const hiddenAboveSmall = (e: ElementNode) => /(^|\s)(sm|md|lg|xl):hidden\b/.test(classText(e));
/** Links that wrap onto a second line on small screens: `class="flex flex-wrap"`, never hidden there. */
const wraps = (nav: ElementNode, ancestors: ElementNode[]) =>
  /(?:^|\s)flex-wrap(?=$|\s)/.test(getStaticProp(nav, 'class') ?? '') && ![nav, ...ancestors].some((e) => HIDDEN_ON_SMALL.test(classText(e)));

/** Tabs of a panel (`class="tabs"`, `aria-label="Inspector tabs"`), breadcrumbs, page numbers and a page's own contents are not the site's menu. */
const isPanelNav = (nav: ElementNode) =>
  /(?:^|\s)tabs(?=$|\s)/.test(getStaticProp(nav, 'class') ?? '') || /\b(?:tabs?|breadcrumbs?|pagination|on this page|table of contents)\b/i.test(getStaticProp(nav, 'aria-label') ?? '');

/** A drawing of a menu (a product mockup): it has buttons or links, and none of them does or opens anything. */
function isMockup(nav: ElementNode): boolean {
  const inside = findElements(nav, () => true).map(({ el }) => el);
  const controls = inside.filter((e) => isTag(e, 'a', 'button'));
  if (controls.length === 0 || inside.some((e) => e.tag === 'slot' || /[A-Z-]/.test(e.tag))) return false;
  return controls.every((e) => !getProp(e, 'href') && !e.props.some((p: any) => p.type === 7 && (p.name === 'on' || (p.name === 'bind' && !p.arg))));
}

/** Parts of a link or button that take no room of their own in the bar. */
const PARTS = ['UIcon', 'Icon', 'UBadge', 'UAvatar', 'UKbd', 'UTooltip', 'ClientOnly'];

/** A bar of at most three written-out entries (Login, Register, a theme switch) that stays visible fits a phone. */
function fitsSmallScreens(nav: ElementNode, ancestors: ElementNode[]): boolean {
  if (nav.tag !== 'nav' || [nav, ...ancestors].some((e) => HIDDEN_ON_SMALL.test(classText(e)))) return false;
  const inside = findElements(nav, () => true).map(({ el }) => el);
  if (inside.some((e) => e.tag === 'slot' || getDirective(e, 'for'))) return false;
  const links = inside.filter((e) => isTag(e, 'a', 'button', 'UButton', 'ULink', 'NuxtLink', 'NuxtLinkLocale', 'RouterLink'));
  const others = inside.filter((e) => /[A-Z-]/.test(e.tag) && !links.includes(e) && !isTag(e, ...PARTS));
  // <NavLinks /> or <AppMenu /> may hold any number of entries.
  if (others.some((e) => /nav|link|menu|item|tab|list/i.test(e.tag))) return false;
  return links.length + others.length <= 3;
}

/** `v-if="isMobile"`, but not `v-if="!isMobile"`. */
const shownOnMobile = (e: ElementNode) =>
  ['if', 'else-if', 'show'].some((d) => /\b(?:is)?(?:mobile|smallScreen)\b/i.test((directiveExp(getDirective(e, d)) ?? '').replace(/!\s*[\w$.]+/g, '')));

/** Navigation made for small screens: a bottom tab bar (`MobileNavBar.vue`), `class="md:hidden"` or `v-if="isMobile"`. */
function hasSmallScreenNav(ctx: AuditContext): boolean {
  return templateFiles(ctx.vueFiles).some((file) => {
    const mobileFile = /(?:mobile|bottom)[-_]?(?:nav|menu|bar|tab)[^/]*\.vue$/i.test(file.relativePath);
    return (
      findElements(
        file.templateAst,
        (e, ancestors) => isTag(e, 'nav', 'UNavigationMenu') && (mobileFile || [e, ...ancestors].some((a) => hiddenAboveSmall(a) || shownOnMobile(a)))
      ).length > 0
    );
  });
}

/** The first navigation that needs room: not footer links, a tab strip, a row that scrolls sideways or two or three links. */
function firstSiteNav(ctx: AuditContext) {
  for (const file of templateFiles(ctx.vueFiles)) {
    if (/footer[^/]*\.vue$/i.test(file.relativePath)) continue;
    const [found] = findElements(
      file.templateAst,
      (e, ancestors) =>
        isTag(e, 'nav', 'UNavigationMenu') &&
        !ancestors.some((a) => isTag(a, 'footer', 'UFooter')) &&
        getStaticProp(e, 'role') !== 'tablist' &&
        !scrollsSideways(classText(e)) &&
        !wraps(e, ancestors) &&
        !isPanelNav(e) &&
        !isMockup(e) &&
        !fitsSmallScreens(e, ancestors)
    );
    if (found) return { file, el: found.el };
  }
  return undefined;
}

/** A hand-made menu button for small screens next to the navigation: `<button class="lg:hidden" aria-label="Toggle menu">`. */
function hasMenuToggle(template: RootNode): boolean {
  return (
    findElements(
      template,
      (e, ancestors) =>
        isTag(e, 'button', 'UButton') &&
        !getProp(e, 'to') &&
        !getProp(e, 'href') &&
        /menu/i.test(e.loc.source) &&
        (hiddenAboveSmall(e) || ancestors.some(hiddenAboveSmall))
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
    if (mobile || hasMenuToggle(nav.file.templateAst) || hasSmallScreenNav(ctx)) return pass(ID, 'medium');
    return result(
      ID,
      [elementViolation(nav.file, nav.el, 'Use <UHeader> (built-in mobile menu) or put the navigation in a <USlideover>/<UDrawer> on small screens.')],
      'medium'
    );
  },
};
