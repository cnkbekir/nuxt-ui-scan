import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ESLint } from 'eslint';
import vueParser from 'vue-eslint-parser';
import plugin from '../src/eslint/index.js';
import { findProjectRoot, resetProjects } from '../src/core/project.js';
import { eslintAddon, startReporting } from '../src/nuxt/module.js';
import { rules } from '../src/rules/index.js';
import { sfc } from './helpers.js';

let root: string;

function write(files: Record<string, string>, dir = root): void {
  for (const [rel, content] of Object.entries(files)) {
    const file = path.join(dir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
}

function eslint(config: 'recommended' | 'all' = 'recommended', settings?: Record<string, unknown>): ESLint {
  return new ESLint({
    cwd: root,
    overrideConfigFile: true,
    overrideConfig: [
      { files: ['**/*.vue'], languageOptions: { parser: vueParser } },
      { ...plugin.configs[config], ...(settings ? { settings } : {}) },
    ],
  });
}

/** `ruleId:line` of every message, for one lint of the files on disk. */
async function lint(linter: ESLint, patterns = ['.']): Promise<string[]> {
  const results = await linter.lintFiles(patterns);
  return results.flatMap((r) => r.messages.map((m) => `${path.relative(root, r.filePath)} ${m.ruleId}:${m.line}`)).sort();
}

const APP = sfc('<UApp><NuxtPage /></UApp>', "useSeoMeta({ title: 'App', description: 'An app' })");
const PACKAGE = JSON.stringify({ dependencies: { nuxt: '^4.0.0', '@nuxt/ui': '^4.0.0' } });

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'nuxt-ui-scan-eslint-')));
  resetProjects();
});

afterEach(() => {
  vi.useRealTimers();
  fs.rmSync(root, { recursive: true, force: true });
});

describe('ESLint plugin', () => {
  it('exposes every scan rule, and only the checks in the recommended config', () => {
    expect(Object.keys(plugin.rules)).toHaveLength(rules.length);
    expect(plugin.rules['a11y-001'].meta?.docs?.url).toMatch(/\/rules\/a11y-001$/);
    const recommended = Object.keys(plugin.configs.recommended.rules ?? {});
    expect(recommended).toHaveLength(rules.filter((r) => r.kind === 'check').length);
    expect(recommended).toContain('nuxt-ui-scan/a11y-001');
    expect(Object.keys(plugin.configs.all.rules ?? {})).toHaveLength(rules.length);
  });

  it('reports a finding on the file and line the scan gives', async () => {
    write({
      'package.json': PACKAGE,
      'app.vue': APP,
      'pages/index.vue': sfc('<div>\n  <UButton icon="i-lucide-trash" />\n  <img src="/a.png">\n</div>'),
    });
    expect(await lint(eslint())).toEqual(['pages/index.vue nuxt-ui-scan/a11y-001:3', 'pages/index.vue nuxt-ui-scan/a11y-002:4']);
  });

  it('reports suggestions only with the all config', async () => {
    write({ 'package.json': PACKAGE, 'app.vue': APP, 'pages/index.vue': sfc('<img src="/a.png" alt="A">') });
    expect(await lint(eslint())).toEqual([]);
    expect(await lint(eslint('all'))).toContain('pages/index.vue nuxt-ui-scan/production-004:2');
  });

  it('lints the text ESLint holds, not the file on disk', async () => {
    write({ 'package.json': PACKAGE, 'app.vue': APP, 'pages/index.vue': sfc('<img src="/a.png">') });
    const linter = eslint();
    const filePath = path.join(root, 'pages/index.vue');
    expect(await lint(linter)).toEqual(['pages/index.vue nuxt-ui-scan/a11y-002:2']);
    const [fixed] = await linter.lintText(sfc('<img src="/a.png" alt="A">'), { filePath });
    expect(fixed.messages).toEqual([]);
    const [again] = await linter.lintText(sfc('<div />\n<img src="/a.png">'), { filePath });
    expect(again.messages.map((m) => `${m.ruleId}:${m.line}`)).toEqual(['nuxt-ui-scan/a11y-002:3']);
  });

  it('keeps the exemptions that come from other files, and sees them change on disk', async () => {
    write({ 'package.json': PACKAGE, 'app.vue': sfc('<UApp><NuxtPage /></UApp>'), 'pages/index.vue': sfc('<div />') });
    const linter = eslint();
    // No page sets metadata: reported on the app root.
    expect(await lint(linter)).toEqual(['app.vue nuxt-ui-scan/foundation-006:1']);

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 60_000);
    write({ 'pages/about.vue': sfc('<div />', "useSeoMeta({ title: 'About', description: 'About us' })") });
    expect(await lint(linter, ['app.vue'])).toEqual([]);
  });

  it('drops an unsaved buffer once another file is linted and the buffer was never saved', async () => {
    write({ 'package.json': PACKAGE, 'app.vue': sfc('<UApp><NuxtPage /></UApp>'), 'pages/index.vue': sfc('<div />') });
    const linter = eslint();
    // The editor holds a version of the page that sets metadata; it is never written to disk.
    await linter.lintText(sfc('<div />', "useSeoMeta({ title: 'Home', description: 'Home page' })"), {
      filePath: path.join(root, 'pages/index.vue'),
    });
    expect(await lint(linter, ['app.vue'])).toEqual([]);

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 60_000);
    expect(await lint(linter, ['app.vue'])).toEqual(['app.vue nuxt-ui-scan/foundation-006:1']);
  });

  it('reads .scanrc.json again when it changes', async () => {
    write({ 'package.json': PACKAGE, 'app.vue': APP, 'pages/index.vue': sfc('<img src="/a.png">') });
    const linter = eslint();
    expect(await lint(linter)).toEqual(['pages/index.vue nuxt-ui-scan/a11y-002:2']);

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 60_000);
    write({ '.scanrc.json': JSON.stringify({ ignoreRules: ['A11Y_002'] }) });
    expect(await lint(linter)).toEqual([]);
  });

  it('honors ignoreRules from .scanrc.json', async () => {
    write({
      'package.json': PACKAGE,
      '.scanrc.json': JSON.stringify({ ignoreRules: ['A11Y_002'] }),
      'app.vue': APP,
      'pages/index.vue': sfc('<div>\n  <img src="/a.png">\n  <UButton icon="i-lucide-x" />\n</div>'),
    });
    expect(await lint(eslint())).toEqual(['pages/index.vue nuxt-ui-scan/a11y-001:4']);
  });

  it('drops findings in paths an override turns off', async () => {
    write({
      'package.json': PACKAGE,
      '.scanrc.json': JSON.stringify({ overrides: [{ files: ['pages/demo/**'], rules: { A11Y_002: 'off' } }] }),
      'app.vue': APP,
      'pages/index.vue': sfc('<img src="/a.png">'),
      'pages/demo/a.vue': sfc('<img src="/b.png">'),
    });
    expect(await lint(eslint())).toEqual(['pages/index.vue nuxt-ui-scan/a11y-002:2']);
  });

  it('scans the nearest package, or the folder named in settings', async () => {
    write({
      'package.json': '{}',
      'apps/web/package.json': PACKAGE,
      'apps/web/app.vue': APP,
      'apps/web/pages/index.vue': sfc('<img src="/a.png">'),
    });
    expect(findProjectRoot(path.join(root, 'apps/web/pages/index.vue'), root)).toBe(path.join(root, 'apps/web'));
    expect(findProjectRoot(path.join(root, 'eslint.config.mjs'), root)).toBe(root);
    expect(await lint(eslint())).toEqual(['apps/web/pages/index.vue nuxt-ui-scan/a11y-002:2']);
    expect(await lint(eslint('recommended', { 'nuxt-ui-scan': { root: 'apps/web' } }))).toEqual([
      'apps/web/pages/index.vue nuxt-ui-scan/a11y-002:2',
    ]);
  });
});

describe('Nuxt module', () => {
  it('adds the plugin config to the one @nuxt/eslint generates, scoped to the app folder', () => {
    const result = eslintAddon('recommended', '/work/app').getConfigs();
    expect(result.imports).toEqual([{ from: 'nuxt-ui-scan/eslint', name: 'default', as: 'nuxtUiScan' }]);
    expect(result.configs).toEqual(['{ ...nuxtUiScan.configs.recommended, settings: {"nuxt-ui-scan":{"root":"/work/app"}} }']);
    expect(eslintAddon('all', '/work/app').getConfigs().configs[0]).toContain('nuxtUiScan.configs.all');
  });

  it('prints the failing checks at start, then what a save did to the findings', async () => {
    write({
      'package.json': PACKAGE,
      'app.vue': APP,
      'pages/index.vue': sfc('<div>\n  <UButton icon="i-lucide-trash" />\n  <img src="/a.png">\n</div>'),
    });
    const logs: string[] = [];
    const { notify, stop } = await startReporting(root, (message) => logs.push(message.replace(/\x1b\[\d+m/g, '')));
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatch(/^UI score \d+\/100 \([A-F]\): 5 checks fail\n/);
    expect(logs[0]).toMatch(/A11Y_001 +.+ {2}pages\/index\.vue:3\n/);
    expect(logs[0]).toMatch(/A11Y_002 +.+ {2}pages\/index\.vue:4\n/);

    // A line added above moves the findings without changing them: nothing to say.
    write({ 'pages/index.vue': sfc('<div>\n  <p>Hi</p>\n  <UButton icon="i-lucide-trash" />\n  <img src="/a.png">\n</div>') });
    notify();
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(logs).toHaveLength(1);

    // The flagged tag is edited, not fixed: neither a new finding nor a fixed one.
    write({ 'pages/index.vue': sfc('<div>\n  <UButton icon="i-lucide-trash" size="sm" />\n  <img src="/a.png">\n</div>') });
    notify();
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(logs).toHaveLength(1);

    write({ 'pages/index.vue': sfc('<div>\n  <UButton icon="i-lucide-trash" />\n  <img src="/a.png" alt="A">\n</div>') });
    notify();
    await vi.waitFor(() => expect(logs).toHaveLength(2));
    expect(logs[1]).toMatch(/^UI score \d+\/100 \([A-F]\), was \d+\n {2}✓ pages\/index\.vue: 1 fixed, 1 left$/);

    write({ 'pages/index.vue': sfc('<div>\n  <UButton icon="i-lucide-trash" aria-label="Delete" />\n  <img src="/a.png" alt="A">\n</div>') });
    notify();
    await vi.waitFor(() => expect(logs).toHaveLength(3));
    expect(logs[2]).toMatch(/, was \d+\n {2}✓ pages\/index\.vue: 1 fixed, none left$/);

    write({ 'pages/about.vue': sfc('<img src="/b.png">', "useSeoMeta({ title: 'About', description: 'About us' })") });
    notify();
    await vi.waitFor(() => expect(logs).toHaveLength(4));
    expect(logs[3]).toMatch(/, was \d+\n {2}pages\/about\.vue:6 {2}A11Y_002 .+\n {4}→ .+$/);

    // Nuxt restarts in the same process: the old instance goes quiet, the new one prints only what changed since.
    stop();
    write({ 'pages/about.vue': sfc('<img src="/b.png" alt="B">', "useSeoMeta({ title: 'About', description: 'About us' })") });
    notify();
    const restarted = await startReporting(root, (message) => logs.push(message.replace(/\x1b\[\d+m/g, '')));
    await new Promise((resolve) => setTimeout(resolve, 400));
    restarted.stop();
    expect(logs).toHaveLength(5);
    expect(logs[4]).toMatch(/, was \d+\n {2}✓ pages\/about\.vue: 1 fixed, none left$/);
  });
});
