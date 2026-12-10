import { defineNuxtModule, useLogger } from '@nuxt/kit';
import type { NuxtModule } from '@nuxt/schema';

export interface ModuleOptions {
  /**
   * Adds the scan rules to the ESLint config that `@nuxt/eslint` generates, so findings show up in the editor and
   * in `eslint .`. `true` enables the checks, `'all'` adds the suggestions too.
   * @default true
   */
  eslint: boolean | 'all';
  /**
   * Prints the score once when the dev server starts.
   * @default true
   */
  report: boolean;
}

/** What `@nuxt/eslint` asks of a module that adds to its generated config. */
interface ESLintConfigAddon {
  name: string;
  getConfigs: () => { imports: Array<{ from: string; name: string; as: string }>; configs: string[] };
}

/**
 * The config item added to the generated ESLint config. It names the app folder as the project to scan, so a
 * nested package.json (a workspace package, a functions folder) is not taken for a project of its own.
 */
export function eslintAddon(preset: 'recommended' | 'all', rootDir: string): ESLintConfigAddon {
  const settings = JSON.stringify({ 'nuxt-ui-scan': { root: rootDir } });
  return {
    name: 'nuxt-ui-scan',
    getConfigs: () => ({
      imports: [{ from: 'nuxt-ui-scan/eslint', name: 'default', as: 'nuxtUiScan' }],
      configs: [`{ ...nuxtUiScan.configs.${preset}, settings: ${settings} }`],
    }),
  };
}

const module: NuxtModule<ModuleOptions> = defineNuxtModule<ModuleOptions>({
  meta: {
    name: 'nuxt-ui-scan',
    configKey: 'uiScan',
    compatibility: { nuxt: '>=3.0.0' },
  },
  defaults: {
    eslint: true,
    report: true,
  },
  setup(options, nuxt) {
    if (options.eslint) {
      const addon = eslintAddon(options.eslint === 'all' ? 'all' : 'recommended', nuxt.options.rootDir);
      // The hook belongs to @nuxt/eslint; without that module nothing calls it.
      (nuxt.hook as (name: string, fn: (addons: ESLintConfigAddon[]) => void) => void)('eslint:config:addons', (addons) => {
        addons.push(addon);
      });
    }

    if (options.report && nuxt.options.dev && !nuxt.options._prepare) {
      nuxt.hook('listen', () => {
        // Not awaited: the scan must never hold up or break the dev server.
        void report(nuxt.options.rootDir).catch(() => {});
      });
    }
  },
});

export default module;

async function report(rootDir: string): Promise<void> {
  const { loadConfig } = await import('../core/config.js');
  const { createContext } = await import('../core/context.js');
  const { runAudit } = await import('../core/runner.js');

  const config = loadConfig(rootDir);
  const ctx = await createContext(rootDir, { framework: config.framework, ignore: config.ignorePaths });
  const summary = await runAudit(ctx, { ignoreRules: config.ignoreRules });
  const failed = summary.results.filter((r) => r.kind === 'check' && !r.passed).length;
  const detail = failed === 0 ? 'all checks pass' : `${failed} ${failed === 1 ? 'check fails' : 'checks fail'}, run \`npx nuxt-ui-scan\` for the list`;
  useLogger('nuxt-ui-scan').info(`UI score ${summary.totalScore}/100 (${summary.grade}): ${detail}`);
}
