import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult } from '../../types/rule.js';
import { isDesktopApp, isInertiaApp, notApplicable, pass, projectViolation, result } from '../helpers.js';
import { findErrorPage } from './error-boundary.js';

const ID = 'FOUNDATION_005';
/**
 * The SPA routes on the client: it creates or uses a router. A vue-router dependency alone is not enough,
 * because @nuxt/ui's Vue plugin needs it as a peer even in a single-view popup.
 */
function hasClientRouter(ctx: AuditContext): boolean {
  // Without a package.json (a partial scan) we can't tell: keep checking.
  if (!ctx.packageJson) return true;
  return (
    ctx.vueFiles.some((f) => /<(RouterView|router-view)\b|\bRouterView\b/.test(f.template ?? '')) ||
    [...ctx.tsFiles, ...ctx.vueFiles].some((f) =>
      f.scripts.some((b) => /\b(createRouter|useRouter|useRoute)\s*\(|from\s+['"](vue-router|vue-router\/auto|@tanstack\/vue-router)['"]/.test(b.content))
    )
  );
}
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
    // A Tauri / Electron window has no address bar: an unknown route is a bug in the app's own links, not a user's URL.
    if (isDesktopApp(ctx)) return notApplicable(ID);
    // No client router (a widget, a browser-extension popup): unknown URLs are the server's to answer.
    if (!ctx.isNuxt && !hasClientRouter(ctx)) return notApplicable(ID);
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
