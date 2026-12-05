import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import { findElements, templateFiles } from '../../core/template.js';
import { elementViolation, notApplicable, result } from '../helpers.js';

const ID = 'PRODUCTION_004';

export const nuxtImageUsedRule: Rule = {
  id: ID,
  name: 'Optimized Images (NuxtImg)',
  category: 'production',
  kind: 'suggestion',
  weight: 0,
  framework: 'nuxt',
  description: 'Suggests <NuxtImg>/<NuxtPicture> from @nuxt/image instead of raw <img> for resizing, lazy loading and modern formats.',
  check: (ctx: AuditContext): RuleResult => {
    if (!ctx.isNuxt) return notApplicable(ID);
    const violations: RuleViolation[] = [];
    const hasNuxtImage = Boolean(ctx.packageJson?.dependencies?.['@nuxt/image'] || ctx.packageJson?.devDependencies?.['@nuxt/image']);

    for (const file of templateFiles(ctx.vueFiles)) {
      for (const { el } of findElements(file.templateAst, (e) => e.tag === 'img')) {
        violations.push(
          elementViolation(
            file,
            el,
            hasNuxtImage ? 'Replace <img> with <NuxtImg> for automatic optimization.' : 'Install @nuxt/image and use <NuxtImg> for automatic optimization.'
          )
        );
      }
    }

    if (violations.length === 0) return notApplicable(ID);
    return result(ID, violations, 'medium');
  },
};
