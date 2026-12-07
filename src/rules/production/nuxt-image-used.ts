import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import { directiveExp, findElements, getDirective, getProp, hasProp, templateFiles } from '../../core/template.js';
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
      // $img = useImage() builds srcsets by hand (e.g. art direction in <picture>): already optimized.
      if (file.scripts.some((b) => /\buseImage\s*\(/.test(b.content))) continue;
      const imgs = findElements(file.templateAst, (e, ancestors) => {
        if (e.tag !== 'img') return false;
        if (hasProp(e, 'srcset') || ancestors.some((a) => a.tag === 'picture')) return false;
        // Third-party favicons cannot go through the IPX optimizer.
        const src = getProp(e, 'src')?.value ?? directiveExp(getDirective(e, 'bind', 'src')) ?? '';
        return !/favicon/i.test(src);
      });
      for (const { el } of imgs) {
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
