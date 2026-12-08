import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult } from '../../types/rule.js';
import { notApplicable, pass, projectViolation, result } from '../helpers.js';

const ID = 'FOUNDATION_003';
const UI_PACKAGES = ['@nuxt/ui', '@nuxt/ui-pro'];

export const nuxtConfigModulesRule: Rule = {
  id: ID,
  layerProvidable: true,
  name: 'Nuxt UI Installed And Registered',
  category: 'foundation',
  kind: 'check',
  weight: 10,
  description:
    '@nuxt/ui must be a dependency and registered: in nuxt.config modules (Nuxt) or via the @nuxt/ui/vite plugin (Vue + Vite).',
  check: (ctx: AuditContext): RuleResult => {
    const pkg = ctx.packageJson;
    if (!pkg) return notApplicable(ID);

    const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
    const pkgFile = ctx.files.find((f) => f.relativePath === 'package.json')!;
    if (!UI_PACKAGES.some((p) => deps[p])) {
      return result(ID, [
        projectViolation(pkgFile.filePath, '@nuxt/ui is not listed in dependencies.', 'Install it: pnpm add @nuxt/ui'),
      ]);
    }

    if (ctx.isNuxt) {
      const config = ctx.tsFiles.find((f) => /^nuxt\.config\.(ts|js|mjs|mts)$/.test(f.relativePath));
      if (!config) return pass(ID, 'medium');
      if (UI_PACKAGES.some((p) => config.content.includes(`'${p}'`) || config.content.includes(`"${p}"`))) return pass(ID);
      return result(ID, [
        projectViolation(config.filePath, "'@nuxt/ui' is not registered in nuxt.config modules.", "Add modules: ['@nuxt/ui'] to nuxt.config.ts."),
      ]);
    }

    const viteConfig = ctx.tsFiles.find((f) => /^vite\.config\.(ts|js|mjs|mts|cjs)$/.test(f.relativePath));
    if (!viteConfig) return pass(ID, 'low');
    if (/@nuxt\/ui(-pro)?\/vite/.test(viteConfig.content)) return pass(ID);
    return result(ID, [
      projectViolation(
        viteConfig.filePath,
        'The @nuxt/ui Vite plugin is not registered.',
        "import ui from '@nuxt/ui/vite' and add ui() to plugins, then app.use(ui) from '@nuxt/ui/vue-plugin' in main.ts."
      ),
    ]);
  },
};
