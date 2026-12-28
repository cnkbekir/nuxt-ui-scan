import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult } from '../../types/rule.js';
import type { ParsedFile } from '../../types/context.js';
import { findElements, templateFiles } from '../../core/template.js';
import { notApplicable, pass, projectViolation, result } from '../helpers.js';

const ID = 'INTERACTION_004';

/**
 * A page that shows nothing because its parent draws everything: no template content, or only bare wrappers
 * (`<div><!-- see cli.vue --></div>`). Text, a component, a slot, media or an element a script fills counts as content.
 */
function drawsNothing(file: ParsedFile): boolean {
  if (!file.templateAst) return false;
  const bare = (node: { children: unknown[] }): boolean =>
    (node.children as any[]).every((c) => {
      if (c.type === 3) return true; // comment
      if (c.type === 2) return c.content.trim() === '';
      return c.type === 1 && /^(div|span|section|main|template)$/.test(c.tag) && c.props.every((p: any) => p.type === 6 && p.name === 'class') && bare(c);
    });
  return bare(file.templateAst);
}

/**
 * Levels of a page below pages/. `repo/[owner]/[repo].vue` names one thing with two parameters, so the pair is one
 * level, unless `repo/[owner]` is a page of its own.
 */
function levels(path: string, pages: Set<string>): number {
  const [, root, rest] = /^(.*?(?:^|\/)pages\/)(.+)\.vue$/.exec(path) ?? [];
  if (!rest) return 0;
  const parts = rest.split('/');
  return parts.filter((part, i) => {
    if (i === 0 || !/^\[.+\]$/.test(part) || !/^\[.+\]$/.test(parts[i - 1])) return true;
    const parent = root + parts.slice(0, i).join('/');
    return pages.has(`${parent}.vue`) || pages.has(`${parent}/index.vue`);
  }).length;
}

export const breadcrumbNavPresentRule: Rule = {
  id: ID,
  layerProvidable: true,
  name: 'Breadcrumbs For Nested Pages',
  category: 'interaction',
  kind: 'suggestion',
  weight: 0,
  description: 'Suggests <UBreadcrumb> when the app has nested routes (pages two or more levels deep).',
  check: (ctx: AuditContext): RuleResult => {
    // components/pages/… holds components, and sign-in steps (auth/reset/[token]) are not a place in a hierarchy.
    const pages = new Set(ctx.vueFiles.map((f) => f.relativePath));
    const nested = ctx.vueFiles.filter(
      (f) =>
        levels(f.relativePath, pages) >= 3 &&
        !drawsNothing(f) &&
        !/(^|\/)components\/(.+\/)?pages\/|(^|\/)pages\/(.+\/)?\(?auth\)?\//.test(f.relativePath)
    );
    if (nested.length === 0) return notApplicable(ID);
    // <UBreadcrumb>, or the project's own (<VBreadcrumbs>, <AppBreadcrumb>).
    const hasBreadcrumb = templateFiles(ctx.vueFiles).some((f) => findElements(f.templateAst, (e) => /breadcrumbs?$/i.test(e.tag)).length > 0);
    if (hasBreadcrumb) return pass(ID);
    return result(
      ID,
      [
        projectViolation(
          nested[0].filePath,
          `${nested.length} deeply nested page(s) but no <UBreadcrumb>.`,
          'Show the page hierarchy with <UBreadcrumb :items="items" /> on nested pages.'
        ),
      ],
      'low'
    );
  },
};
