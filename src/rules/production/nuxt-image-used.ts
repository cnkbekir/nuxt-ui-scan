import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import { findElements, getProp, hasProp, templateFiles } from '../../core/template.js';
import { elementViolation, notApplicable, result } from '../helpers.js';

const ID = 'PRODUCTION_004';

const SVG_LITERAL = String.raw`(["'\`])[^"'\`]*\.svg(?:[?#][^"'\`]*)?`;
/** `'/a.svg'`, `\`/logos/${name}.svg\`` or `dark ? '/a.svg' : '/b.svg'`: every possible value is an SVG. */
const SVG_EXPRESSION = new RegExp(String.raw`^\s*(?:[^?]+\?\s*${SVG_LITERAL}\1\s*:\s*)?${SVG_LITERAL}\2\s*$`, 'i');

const LITERAL = String.raw`(?:"[^"]*"|'[^']*'|\`[^\`]*\`)`;
const LOCAL_FILE = String.raw`["'\`](?:~|@|\.{0,2})\/(?!\/)[^"'\`]*\.(?:png|jpe?g|webp|avif|gif)["'\`]`;
/** `'/hero.png'`, `` `/covers/${slug}.webp` `` or `open ? '/a.jpg' : '/b.svg'`: a bound source that names a file of the project. */
const LOCAL_FILE_EXPRESSION = new RegExp(
  String.raw`^\s*(?:${LOCAL_FILE}|[^?]+\?\s*(?:${LOCAL_FILE}\s*:\s*${LITERAL}|${LITERAL}\s*:\s*${LOCAL_FILE}))\s*$`,
  'i'
);

/** Sources that gain nothing from resizing: vector files (sharp at any size), inline data and generated badges. */
function isNotOptimizable(value: string, bound: boolean): boolean {
  if (/favicon|img\.shields\.io|vercel\.com\/button/i.test(value)) return true;
  if (bound) return SVG_EXPRESSION.test(value);
  return /^(data|blob):/i.test(value.trim()) || /\.svg(?:[?#]|$)/i.test(value.trim());
}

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
    const hasNuxtImage =
      Boolean(ctx.packageJson?.dependencies?.['@nuxt/image'] || ctx.packageJson?.devDependencies?.['@nuxt/image']) ||
      ctx.tsFiles.some((f) => /^nuxt\.config\./.test(f.relativePath) && /['"`]@nuxt\/image['"`]/.test(f.content));

    for (const file of templateFiles(ctx.vueFiles)) {
      // $img = useImage() builds srcsets by hand (e.g. art direction in <picture>): already optimized.
      if (file.scripts.some((b) => /\buseImage\s*\(/.test(b.content))) continue;
      const imgs = findElements(file.templateAst, (e, ancestors) => {
        if (e.tag !== 'img') return false;
        if (hasProp(e, 'srcset') || ancestors.some((a) => a.tag === 'picture')) return false;
        const src = getProp(e, 'src');
        const bound = src?.kind === 'bound';
        // Without @nuxt/image, a source known only at runtime (an avatar, an upload, a scraped URL) is no case for adding
        // it: the optimizer needs an allowed domain and gains little on a thumbnail. The project's own files are.
        if (bound && !hasNuxtImage && !LOCAL_FILE_EXPRESSION.test(src?.value ?? '')) return false;
        return !isNotOptimizable(src?.value ?? '', bound);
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
