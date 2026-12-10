import { defineNuxtModule, useLogger } from '@nuxt/kit';
import type { NuxtModule } from '@nuxt/schema';
import type { AuditSummary } from '../types/result.js';

export interface ModuleOptions {
  /**
   * Adds the scan rules to the ESLint config that `@nuxt/eslint` generates, so findings show up in the editor and
   * in `eslint .`. `true` enables the checks, `'all'` adds the suggestions too.
   * @default true
   */
  eslint: boolean | 'all';
  /**
   * Prints the score and the failing checks when the dev server starts, then the findings of a file when a save
   * changes them.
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
    // `modules: ['nuxt-ui-scan']` reaches this file through the `./nuxt` export, which Nuxt resolves since 3.9.
    compatibility: { nuxt: '>=3.9.0' },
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
      const logger = useLogger('nuxt-ui-scan');
      let reporting: Reporting | undefined;
      let closed = false;
      let missed = false;
      nuxt.hook('listen', () => {
        // Not awaited: the scan must never hold up or break the dev server.
        void startReporting(nuxt.options.rootDir, (message) => logger.info(message))
          .then((started) => {
            reporting = started;
            if (closed) started.stop();
            else if (missed) started.notify();
          })
          .catch(() => {});
      });
      nuxt.hook('builder:watch', () => {
        // A save during the first scan may or may not be in its result: scan once more when it is done.
        if (reporting) reporting.notify();
        else missed = true;
      });
      nuxt.hook('close', () => {
        closed = true;
        reporting?.stop();
      });
    }
  },
});

export default module;

/** Time to let a burst of file events (a save, a formatter, a branch switch) settle before scanning again. */
const SETTLE_MS = 200;

/** What `startReporting` hands back: `notify` on each file event, `stop` when the dev server closes or restarts. */
export interface Reporting {
  notify: () => void;
  stop: () => void;
}

/**
 * The last result printed for each project. Nuxt restarts inside the same process (a config change, the first or
 * last page): the new instance then prints what changed since, not the whole list again.
 */
const printed = new Map<string, AuditSummary>();

/**
 * Scans the project and prints the result, then scans again after file changes and prints what the change did to
 * the findings.
 */
export async function startReporting(rootDir: string, log: (message: string) => void): Promise<Reporting> {
  const { auditProject } = await import('../core/project.js');
  const { rules } = await import('../rules/index.js');
  const { startReport, changeReport } = await import('./report.js');

  let stopped = false;
  const print = (next: AuditSummary): void => {
    if (stopped) return;
    const before = printed.get(rootDir);
    const message = before ? changeReport(before, next, rules) : startReport(next, rules);
    printed.set(rootDir, next);
    if (message) log(message);
  };
  print(await auditProject(rootDir));

  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  let again = false;
  const rescan = async (): Promise<void> => {
    if (running) {
      again = true;
      return;
    }
    running = true;
    try {
      print(await auditProject(rootDir));
    } catch {
      // A scan that fails mid-edit (a file removed while it was read) is made up for by the next one.
    } finally {
      running = false;
      if (again) {
        again = false;
        notify();
      }
    }
  };

  function notify(): void {
    if (stopped) return;
    clearTimeout(timer);
    timer = setTimeout(() => void rescan(), SETTLE_MS);
    timer.unref?.();
  }

  return {
    notify,
    stop: () => {
      stopped = true;
      clearTimeout(timer);
    },
  };
}
