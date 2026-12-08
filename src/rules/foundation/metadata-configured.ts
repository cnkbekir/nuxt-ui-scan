import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult } from '../../types/rule.js';
import { pass, projectViolation, result, rootComponentPath } from '../helpers.js';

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

    const indexHtml = ctx.files.find((f) => f.relativePath === 'index.html');
    if (indexHtml && /<title>\s*[^<\s][^<]*<\/title>/i.test(indexHtml.content)) return pass(ID, 'medium');

    return result(ID, [
      projectViolation(
        rootComponentPath(ctx.vueFiles),
        'No page title / meta configuration found.',
        "Call useSeoMeta({ title, description }) in pages (or set app.head.title in nuxt.config / <title> in index.html)."
      ),
    ]);
  },
};
