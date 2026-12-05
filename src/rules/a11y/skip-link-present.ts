import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult } from '../../types/rule.js';
import { classText, findElements, getStaticProp, hasTextContent, templateFiles } from '../../core/template.js';
import { pass, projectViolation, result, rootComponentPath } from '../helpers.js';

const ID = 'A11Y_005';

export const skipLinkPresentRule: Rule = {
  id: ID,
  name: 'Skip Link Present',
  category: 'accessibility',
  kind: 'suggestion',
  weight: 0,
  description: 'Suggests a "skip to content" link so keyboard users can bypass repeated navigation.',
  check: (ctx: AuditContext): RuleResult => {
    for (const file of templateFiles(ctx.vueFiles)) {
      const found = findElements(file.templateAst, (el) => {
        if (el.tag !== 'a' && el.tag !== 'ULink' && el.tag !== 'NuxtLink') return false;
        const href = getStaticProp(el, 'href') ?? getStaticProp(el, 'to') ?? '';
        if (!href.startsWith('#')) return false;
        const cls = classText(el);
        const text = el.loc.source.toLowerCase();
        return cls.includes('sr-only') || text.includes('skip') || (hasTextContent(el) && /main|content/.test(href));
      });
      if (found.length > 0) return pass(ID);
    }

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
