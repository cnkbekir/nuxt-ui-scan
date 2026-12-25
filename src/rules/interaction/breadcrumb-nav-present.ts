import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult } from '../../types/rule.js';
import { findElements, templateFiles } from '../../core/template.js';
import { notApplicable, pass, projectViolation, result } from '../helpers.js';

const ID = 'INTERACTION_004';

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
    const nested = ctx.vueFiles.filter(
      (f) =>
        /(^|\/)pages\/[^/]+\/[^/]+\/.+\.vue$/.test(f.relativePath) &&
        // A route placeholder whose parent draws everything (`<template><!-- see cli.vue --></template>`) shows no page.
        (!f.templateAst || f.templateAst.children.some((c) => c.type === 1)) &&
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
