import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult } from '../../types/rule.js';
import { classText, findElements, getStaticProp, hasProp, hasTextContent, isTag, templateFiles } from '../../core/template.js';
import { notApplicable, pass, projectViolation, result, rootComponentPath } from '../helpers.js';

const ID = 'A11Y_005';
/** Blocks that repeat on every page: <nav>, <header>, <aside>, UHeader, AppSidebar, NavigationMenu, … */
const REPEATED_BLOCK = /^(nav|header|aside)$|nav|header|sidebar|menu|toolbar|topbar/i;

export const skipLinkPresentRule: Rule = {
  id: ID,
  layerProvidable: true,
  name: 'Skip Link Present',
  category: 'accessibility',
  kind: 'suggestion',
  weight: 0,
  description: 'Suggests a "skip to content" link so keyboard users can bypass repeated navigation.',
  check: (ctx: AuditContext): RuleResult => {
    for (const file of templateFiles(ctx.vueFiles)) {
      const found = findElements(file.templateAst, (el) => {
        // <UButton to="#main"> renders an <a> as well.
        if (!isTag(el, 'a', 'ULink', 'NuxtLink', 'RouterLink', 'UButton')) return false;
        const href = getStaticProp(el, 'href') ?? getStaticProp(el, 'to') ?? '';
        if (!href.startsWith('#')) return false;
        const cls = classText(el);
        const text = el.loc.source.toLowerCase();
        const named = hasTextContent(el) || hasProp(el, 'label', 'aria-label');
        return cls.includes('sr-only') || text.includes('skip') || (named && /main|content/.test(href));
      });
      if (found.length > 0) return pass(ID);
    }

    // Nothing comes before the content, so there is nothing to skip.
    const hasRepeatedBlock = templateFiles(ctx.vueFiles).some((f) => findElements(f.templateAst, (e) => REPEATED_BLOCK.test(e.tag)).length > 0);
    if (!hasRepeatedBlock) return notApplicable(ID);

    return result(
      ID,
      [
        projectViolation(
          rootComponentPath(ctx.vueFiles),
          'No skip-to-content link found.',
          'Add <a href="#main" class="sr-only focus:not-sr-only">Skip to content</a> as the first focusable element of your layout.'
        ),
      ],
      'medium'
    );
  },
};
