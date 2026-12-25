import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult } from '../../types/rule.js';
import { isBrowserExtension, isDesktopApp, isServerShell, notApplicable, pass, projectViolation, result } from '../helpers.js';

const ID = 'FOUNDATION_004';
const ICON_LINK = /rel\s*[:=]\s*["'](?:shortcut\s+)?icon["']|rel\s*[:=]\s*["']apple-touch-icon["']/i;

export const faviconPresentRule: Rule = {
  id: ID,
  layerProvidable: true,
  name: 'Favicon Present',
  category: 'foundation',
  kind: 'check',
  weight: 5,
  description: 'A favicon must exist in public/ or be linked from index.html, nuxt.config app.head, or useHead().',
  check: (ctx: AuditContext): RuleResult => {
    // An extension's toolbar and store icons are declared in its manifest; its pages have no tab icon to set.
    if (isBrowserExtension(ctx)) return notApplicable(ID);
    // A desktop window has no tab: its icon is part of the native bundle (tauri.conf.json, electron-builder).
    if (isDesktopApp(ctx)) return notApplicable(ID);
    const inPublic = ctx.files.some((f) => /(^|\/)public\/(favicon\.[a-z]+|[^/]+\.ico)$/i.test(f.relativePath));
    if (inPublic) return pass(ID);

    const linked = ctx.files.some(
      (f) => (f.kind === 'html' || f.kind === 'script' || f.kind === 'vue' || isServerShell(f.relativePath)) && ICON_LINK.test(f.content)
    );
    if (linked) return pass(ID);

    return result(ID, [
      projectViolation(
        'public/favicon.ico',
        'No favicon in public/ and no <link rel="icon"> configured.',
        'Add public/favicon.ico (or .svg) or link one via app.head / useHead({ link: [{ rel: "icon", href: "/favicon.svg" }] }).'
      ),
    ]);
  },
};
