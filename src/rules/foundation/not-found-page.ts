import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult } from '../../types/rule.js';
import { isInertiaApp, notApplicable, pass, projectViolation, result } from '../helpers.js';
import { findErrorPage } from './error-boundary.js';

const ID = 'FOUNDATION_005';
const ROUTER_CATCH_ALL = /:pathMatch\(\.\*\)|:catchAll\(\.\*\)|path\s*:\s*['"]\*['"]|:\w+\(\.\*\)\*/;

export const notFoundPageRule: Rule = {
  id: ID,
  layerProvidable: true,
  name: '404 Page',
  category: 'foundation',
  kind: 'check',
  weight: 8,
  description: 'Unknown routes must render a helpful 404: error.vue / a catch-all page (Nuxt) or a router catch-all route (SPA).',
  check: (ctx: AuditContext): RuleResult => {
    // Unknown URLs never reach the client router: the server (Laravel, Rails) answers them.
    if (!ctx.isNuxt && isInertiaApp(ctx)) return notApplicable(ID);
    const catchAllPage = ctx.vueFiles.some((f) => /(^|\/)pages\/(.*\/)?\[\.\.\.[^\]]*\]\.vue$/.test(f.relativePath));
    if (catchAllPage) return pass(ID);

    if (ctx.isNuxt) {
      if (findErrorPage(ctx.vueFiles)) return pass(ID);
    } else {
      const routerCatchAll = [...ctx.tsFiles, ...ctx.vueFiles].some((f) => f.scripts.some((b) => ROUTER_CATCH_ALL.test(b.content)));
      if (routerCatchAll) return pass(ID);
    }

    return result(ID, [
      projectViolation(
        ctx.isNuxt ? 'error.vue' : 'src/router',
        'No 404 handling found for unknown routes.',
        ctx.isNuxt
          ? 'Add error.vue (handles 404s) or pages/[...slug].vue with <UError :error="{ statusCode: 404 }" />.'
          : "Add a catch-all route: { path: '/:pathMatch(.*)*', component: NotFound }."
      ),
    ]);
  },
};
