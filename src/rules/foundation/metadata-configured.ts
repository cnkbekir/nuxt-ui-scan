import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult } from '../../types/rule.js';
import { isInertiaApp, pass, projectViolation, result, rootComponentPath } from '../helpers.js';

const ID = 'FOUNDATION_006';

export const metadataConfiguredRule: Rule = {
  id: ID,
  layerProvidable: true,
  name: 'Page Metadata Configured',
  category: 'foundation',
  kind: 'check',
  weight: 8,
  description: 'Pages need a title/description via useHead, useSeoMeta, nuxt.config app.head, or an index.html <title>.',
  check: (ctx: AuditContext): RuleResult => {
    const usesHead = [...ctx.vueFiles, ...ctx.tsFiles].some((f) =>
      f.scripts.some((b) => /\buse(Head|SeoMeta|ServerSeoMeta|ServerHead)\s*\(/.test(b.content))
    );
    if (usesHead) return pass(ID);

    const nuxtConfig = ctx.tsFiles.find((f) => /^nuxt\.config\./.test(f.relativePath));
    if (nuxtConfig && /head\s*:\s*\{[\s\S]*?title\s*:/.test(nuxtConfig.content)) return pass(ID);

    // index.html, other Vite page entries, or a Blade layout (Laravel + Inertia).
    const shells = ctx.files.filter((f) => f.kind === 'html' || f.relativePath.endsWith('.blade.php'));
    if (shells.some((f) => /<title\b[^>]*>\s*[^<\s][^<]*<\/title>/i.test(f.content))) return pass(ID, 'medium');

    if (isInertiaApp(ctx)) {
      const inertiaTitle =
        ctx.vueFiles.some((f) => /<Head\b/.test(f.template ?? '')) ||
        ctx.tsFiles.some((f) => /createInertiaApp\s*\(\s*\{[\s\S]*?\btitle\s*:/.test(f.content));
      if (inertiaTitle) return pass(ID);
    }

    return result(ID, [
      projectViolation(
        rootComponentPath(ctx.vueFiles),
        'No page title / meta configuration found.',
        "Call useSeoMeta({ title, description }) in pages (or set app.head.title in nuxt.config / <title> in index.html)."
      ),
    ]);
  },
};
