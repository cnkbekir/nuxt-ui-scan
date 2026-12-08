import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult } from '../../types/rule.js';
import { notApplicable, pass, projectViolation, result } from '../helpers.js';

const ID = 'FOUNDATION_008';
const NUXT_UI_IMPORT = /@import\s+["']@nuxt\/ui(?:-pro)?(?:\/[^"']*)?["']/;

export const nuxtUiCssImportRule: Rule = {
  id: ID,
  layerProvidable: true,
  name: 'Nuxt UI CSS Import Configured',
  category: 'foundation',
  kind: 'check',
  minNuxtUi: 3,
  weight: 8,
  description: 'Nuxt UI v3/v4 requires @import "@nuxt/ui" in your main CSS entry so component theme tokens and styles are generated.',
  check: (ctx: AuditContext): RuleResult => {
    const pkg = ctx.packageJson;
    if (!pkg) return notApplicable(ID);

    const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
    const uiVersion = deps['@nuxt/ui'] ?? deps['@nuxt/ui-pro'];
    if (!uiVersion || /^[\^~]?2\./.test(String(uiVersion))) return notApplicable(ID);

    const cssFiles = ctx.files.filter((f) => f.kind === 'css');
    if (cssFiles.length === 0) return notApplicable(ID);

    if (cssFiles.some((f) => NUXT_UI_IMPORT.test(f.content))) return pass(ID);

    const nuxtConfig = ctx.tsFiles.find((f) => /^nuxt\.config\./.test(f.relativePath));
    if (nuxtConfig && /\bcss\s*:\s*false\b/.test(nuxtConfig.content)) return notApplicable(ID);

    const target =
      cssFiles.find((f) => /(^|\/)(main|app)\.css$/i.test(f.relativePath)) ?? cssFiles[0];

    return result(ID, [
      projectViolation(
        target.filePath,
        'No `@import "@nuxt/ui"` directive found in project CSS files.',
        'Add `@import "tailwindcss";` and `@import "@nuxt/ui";` to your main CSS file.'
      ),
    ]);
  },
};
