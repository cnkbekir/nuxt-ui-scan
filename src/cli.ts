import { cac } from 'cac';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import * as p from '@clack/prompts';
import pc from 'picocolors';
import { createContext } from './core/context.js';
import { runAudit } from './core/runner.js';
import { rules } from './rules/index.js';
import { reportConsole } from './reporters/console.js';
import { reportJSON } from './reporters/json.js';
import { generateAIPrompt } from './reporters/ai-prompt.js';
import type { FrameworkType } from './types/context.js';
import type { AuditSummary } from './types/result.js';

interface ScanConfig {
  framework?: FrameworkType;
  ignoreRules?: string[];
  ignorePaths?: string[];
}

function loadConfig(projectDir: string): ScanConfig {
  for (const configFile of ['.scanrc.json', 'nuxt-ui-scan.config.json']) {
    const fullPath = path.join(projectDir, configFile);
    if (!fs.existsSync(fullPath)) continue;
    try {
      return JSON.parse(fs.readFileSync(fullPath, 'utf-8'));
    } catch {
      console.error(`nuxt-ui-scan: could not parse ${configFile}; ignoring it.`);
    }
  }
  return {};
}

function readVersion(): string {
  try {
    const require = createRequire(import.meta.url);
    return require('../package.json').version as string;
  } catch {
    return '0.0.0';
  }
}

function splitList(value: unknown): string[] {
  if (!value) return [];
  return String(value).split(',').map((s) => s.trim()).filter(Boolean);
}

const cli = cac('nuxt-ui-scan');

cli
  .command('[dir]', 'Audit a Nuxt UI (Nuxt or Vue + Vite) project for UI/UX defects')
  .option('--json', 'Output results as JSON')
  .option('--prompt', 'Output a Markdown remediation plan for AI coding agents')
  .option('--verbose', 'Show every issue and suggestion detail')
  .option('--fail-under <score>', 'Exit with code 1 if the score is below the threshold')
  .option('--framework <type>', 'Force framework: nuxt or vue-spa (auto-detected by default)')
  .option('--ignore <rules>', 'Comma-separated rule IDs to skip (e.g. PRODUCTION_005,A11Y_004)')
  .option('--ignore-paths <globs>', 'Comma-separated globs to exclude from scanning (e.g. "playground/**")')
  .action(async (dir: string | undefined, options: Record<string, any>) => {
    const projectDir = path.resolve(dir ?? '.');
    const config = loadConfig(projectDir);
    const failUnder = options.failUnder !== undefined ? Number(options.failUnder) : undefined;
    const framework = (options.framework as FrameworkType | undefined) ?? config.framework;
    const ignoreRules = Array.from(new Set([...(config.ignoreRules ?? []), ...splitList(options.ignore)]));
    const ignorePaths = [...(config.ignorePaths ?? []), ...splitList(options.ignorePaths)];

    if (failUnder !== undefined && Number.isNaN(failUnder)) {
      console.error('nuxt-ui-scan: --fail-under expects a number.');
      process.exit(2);
    }
    if (!fs.existsSync(projectDir)) {
      console.error(`nuxt-ui-scan: directory not found: ${projectDir}`);
      process.exit(2);
    }

    const machine = Boolean(options.json || options.prompt);
    const spinner = machine ? undefined : p.spinner();

    let summary: AuditSummary;
    try {
      if (spinner) {
        p.intro(pc.bgCyan(pc.black(' nuxt-ui-scan ')));
        spinner.start('Scanning project…');
      }
      const ctx = await createContext(projectDir, { framework, ignore: ignorePaths });
      summary = await runAudit(ctx, { ignoreRules });
      spinner?.stop(`Scanned ${ctx.files.length} files (${ctx.framework})`);
    } catch (error) {
      spinner?.stop('Scan failed');
      const message = error instanceof Error ? error.message : String(error);
      if (options.json) console.error(JSON.stringify({ error: message }));
      else p.log.error(pc.red(message));
      process.exit(1);
    }

    if (options.json) console.log(reportJSON(summary, rules));
    else if (options.prompt) console.log(generateAIPrompt(summary, rules));
    else reportConsole(summary, rules, { verbose: Boolean(options.verbose) });

    if (failUnder !== undefined && summary.totalScore < failUnder) {
      if (!machine) p.log.error(pc.red(`Score ${summary.totalScore} is below threshold ${failUnder}`));
      process.exit(1);
    }
  });

cli.help();
cli.version(readVersion());
cli.parse();
