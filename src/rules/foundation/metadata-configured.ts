import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult } from '../../types/rule.js';
import type { ParsedFile } from '../../types/context.js';
import { calleeName, getScriptAst, walkAst } from '../../core/script.js';
import { findElements, hasProp } from '../../core/template.js';
import { isInertiaApp, isServerShell, isTauriApp, notApplicable, pass, projectViolation, result, rootComponentPath } from '../helpers.js';

const ID = 'FOUNDATION_006';

/** Inertia's <Head title="…"> or <Head><title>…</title></Head>. */
function inertiaHeadWithTitle(file: ParsedFile): boolean {
  if (!file.templateAst) return false;
  return findElements(file.templateAst, (e) => e.tag === 'Head' && (hasProp(e, 'title') || findElements(e, (c) => c.tag === 'title').length > 0)).length > 0;
}

/** createInertiaApp({ title: (t) => … }): a title callback for every page. */
function inertiaAppTitle(file: ParsedFile): boolean {
  let found = false;
  for (const block of file.scripts) {
    const ast = getScriptAst(block);
    if (!ast) continue;
    walkAst(ast, (n) => {
      if (found || n.type !== 'CallExpression' || calleeName(n) !== 'createInertiaApp') return;
      const opts = n.arguments[0];
      if (opts?.type !== 'ObjectExpression') return;
      found = opts.properties.some(
        (p) => (p.type === 'ObjectProperty' || p.type === 'ObjectMethod') && p.key.type === 'Identifier' && p.key.name === 'title'
      );
    });
  }
  return found;
}

export const metadataConfiguredRule: Rule = {
  id: ID,
  layerProvidable: true,
  name: 'Page Metadata Configured',
  category: 'foundation',
  kind: 'check',
  weight: 8,
  description: 'Pages need a title/description via useHead, useSeoMeta, nuxt.config app.head, or an index.html <title>.',
  check: (ctx: AuditContext): RuleResult => {
    if (isTauriApp(ctx)) return notApplicable(ID);
    const usesHead = [...ctx.vueFiles, ...ctx.tsFiles].some((f) =>
      f.scripts.some((b) => /\buse(Head|SeoMeta|ServerSeoMeta|ServerHead)\s*\(/.test(b.content))
    );
    if (usesHead) return pass(ID);

    const nuxtConfig = ctx.tsFiles.find((f) => /^nuxt\.config\./.test(f.relativePath));
    if (nuxtConfig && /head\s*:\s*\{[\s\S]*?title\s*:/.test(nuxtConfig.content)) return pass(ID);
    // Nuxt SEO (nuxt-seo-utils) builds the default title and description from `site: { name, description }`.
    if (
      nuxtConfig &&
      /['"](@nuxtjs\/seo|@nuxtseo\/module|nuxt-seo-utils)['"]/.test(nuxtConfig.content) &&
      /\bsite\s*:\s*\{[^{}]*\bname\s*:/.test(nuxtConfig.content)
    ) return pass(ID);

    // index.html, other Vite page entries, or a Blade / ERB layout (Laravel or Rails + Inertia).
    const shells = ctx.files.filter((f) => f.kind === 'html' || isServerShell(f.relativePath));
    // A literal title, or an ERB / Blade expression (`<title><%= content_for(:title) || "App" %></title>`).
    if (shells.some((f) => /<title\b[^>]*>\s*(?:[^<\s]|<%|\{\{)[\s\S]*?<\/title>/i.test(f.content))) return pass(ID, 'medium');

    if (isInertiaApp(ctx)) {
      if (ctx.vueFiles.some(inertiaHeadWithTitle) || ctx.tsFiles.some(inertiaAppTitle)) return pass(ID);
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
