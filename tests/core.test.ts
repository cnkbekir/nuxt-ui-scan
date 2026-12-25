import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createContext } from '../src/core/context.js';
import { parseFile } from '../src/core/parser.js';
import { findElements, getProp, hasTextContent, isTag, normalizeTag, startTagSource } from '../src/core/template.js';
import { asyncFunctionNames, findCalls } from '../src/core/script.js';
import { runAudit } from '../src/core/runner.js';
import { calculateScore } from '../src/core/scoring.js';
import type { Rule } from '../src/types/rule.js';
import { ctx, sfc } from './helpers.js';

describe('parser', () => {
  it('parses SFC template AST with absolute line numbers', () => {
    const file = parseFile('/p/a.vue', 'a.vue', sfc('  <div>\n    <UButton icon="i-x" />\n  </div>', 'const a = 1'));
    expect(file.kind).toBe('vue');
    const [btn] = findElements(file.templateAst!, (el) => isTag(el, 'UButton'));
    expect(btn.el.loc.start.line).toBe(7);
  });

  it('parses script blocks with original line offsets', () => {
    const file = parseFile('/p/a.vue', 'a.vue', sfc('<div />', 'const a = 1\nconsole.log(a)'));
    const [call] = findCalls([file], (n) => n === 'console.log');
    expect(call.call.loc!.start.line).toBe(3);
  });

  it('treats .ts/.js files as script and package.json as json', () => {
    expect(parseFile('/p/x.ts', 'x.ts', 'export const a = 1').kind).toBe('script');
    expect(parseFile('/p/x.mjs', 'x.mjs', '').kind).toBe('script');
    expect(parseFile('/p/x.d.ts', 'x.d.ts', '').kind).not.toBe('script');
    expect(parseFile('/p/package.json', 'package.json', '{}').kind).toBe('json');
    expect(parseFile('/p/public/favicon.ico', 'public/favicon.ico', '').kind).toBe('asset');
  });

  it('skips template AST for non-HTML template languages', () => {
    const file = parseFile('/p/a.vue', 'a.vue', '<template lang="pug">\ndiv\n</template>');
    expect(file.templateAst).toBeUndefined();
  });
});

describe('template helpers', () => {
  const root = parseFile('/p/a.vue', 'a.vue', sfc(
    '<u-button :aria-label="t" leading-icon="i-a" /><UButton>Save</UButton><UButton><UIcon name="x" /></UButton><UButton><template #trailing>x</template></UButton>'
  )).templateAst!;
  const buttons = findElements(root, (el) => isTag(el, 'UButton')).map((m) => m.el);

  it('normalizes kebab-case component tags', () => {
    expect(normalizeTag('u-button')).toBe('UButton');
    expect(normalizeTag('nuxt-img')).toBe('NuxtImg');
    expect(normalizeTag('div')).toBe('div');
    expect(buttons).toHaveLength(4);
  });

  it('reads static and bound props in either casing', () => {
    expect(getProp(buttons[0], 'aria-label')?.kind).toBe('bound');
    expect(getProp(buttons[0], 'leadingIcon')?.value).toBe('i-a');
    expect(getProp(buttons[1], 'label')).toBeUndefined();
  });

  it('detects text content but ignores icons and named slots', () => {
    expect(hasTextContent(buttons[1])).toBe(true);
    expect(hasTextContent(buttons[2])).toBe(false);
    expect(hasTextContent(buttons[3])).toBe(false);
  });

  it('extracts the opening tag source', () => {
    expect(startTagSource(buttons[1])).toBe('<UButton>');
  });

  it('collects async function names', () => {
    const file = parseFile('/p/a.vue', 'a.vue', sfc('<div />', 'async function a() {}\nconst b = async () => {}\nfunction c() {}'));
    expect([...asyncFunctionNames(file)].sort()).toEqual(['a', 'b']);
  });
});

describe('framework detection', () => {
  it('detects nuxt from package.json', () => {
    expect(ctx({ 'package.json': JSON.stringify({ dependencies: { nuxt: '^4.0.0' } }) }).framework).toBe('nuxt');
  });

  it('detects nuxt from nuxt.config', () => {
    expect(ctx({ 'nuxt.config.ts': 'export default defineNuxtConfig({})' }).framework).toBe('nuxt');
  });

  it('detects vue-spa from vue dependency', () => {
    expect(ctx({ 'package.json': JSON.stringify({ dependencies: { vue: '^3.5.0', '@nuxt/ui': '^4.0.0' } }) }).framework).toBe('vue-spa');
  });

  it('honors explicit override', () => {
    expect(ctx({ 'nuxt.config.ts': '' }, 'vue-spa').isNuxt).toBe(false);
  });

  it('scans this repository from disk including package.json', async () => {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const c = await createContext(root);
    expect(c.packageJson?.name).toBe('nuxt-ui-scan');
    expect(c.files.some((f) => f.relativePath.includes('node_modules'))).toBe(false);
  });
});

describe('Nuxt layers', () => {
  it('lists external layers from extends and leaves local ./ layers out', () => {
    const c = ctx({ 'nuxt.config.ts': "export default defineNuxtConfig({ extends: ['docus', '../base', './layers/local', 'github:org/theme'] })" });
    expect(c.nuxtLayers).toEqual(['docus', '../base', 'github:org/theme']);
    expect(ctx({ 'nuxt.config.ts': "export default defineNuxtConfig({ extends: 'docus' })" }).nuxtLayers).toEqual(['docus']);
    expect(ctx({ 'nuxt.config.ts': 'export default defineNuxtConfig({})' }).nuxtLayers).toEqual([]);
    const tricky = `export default defineNuxtConfig({
  // extends: ['docus'],
  typescript: { tsConfig: { extends: '../tsconfig.base.json' } },
  extends: [['./local', { meta: { name: 'staging' } }], ['@acme/theme', { install: true }]],
})`;
    expect(ctx({ 'nuxt.config.ts': tricky }).nuxtLayers).toEqual(['@acme/theme']);
  });

  it('does not fail app-shell checks a layer can provide, and says so', async () => {
    const files = {
      'package.json': JSON.stringify({ dependencies: { nuxt: '^4.0.0', docus: '^5.0.0' } }),
      'nuxt.config.ts': "export default defineNuxtConfig({ extends: ['docus'] })",
      'app/components/Hero.vue': sfc('<UButton aria-label="Go" icon="i-x" />'),
    };
    const summary = await runAudit(ctx(files));
    const byId = Object.fromEntries(summary.results.map((r) => [r.ruleId, r]));
    for (const id of ['FOUNDATION_001', 'FOUNDATION_002', 'FOUNDATION_003', 'FOUNDATION_005']) {
      expect(byId[id].notApplicable, id).toBe(true);
    }
    expect(summary.warnings.some((w) => w.includes('docus'))).toBe(true);

    const plain = await runAudit(ctx({ ...files, 'nuxt.config.ts': 'export default defineNuxtConfig({})' }));
    expect(plain.results.find((r) => r.ruleId === 'FOUNDATION_001')!.passed).toBe(false);
  });

  it('leaves layout suggestions to a layer, except @nuxt/ui-pro, which ships no layout', async () => {
    const skipLink = async (layer: string) => {
      const c = ctx({
        'package.json': JSON.stringify({ dependencies: { nuxt: '^4.0.0' } }),
        'nuxt.config.ts': `export default defineNuxtConfig({ extends: ['${layer}'] })`,
        'app.vue': sfc('<UApp><header>Logo</header><NuxtPage /></UApp>'),
      });
      return (await runAudit(c)).results.find((r) => r.ruleId === 'A11Y_005')!;
    };
    expect((await skipLink('docus')).notApplicable).toBe(true);
    expect((await skipLink('@nuxt/ui-pro')).passed).toBe(false);
  });
});

describe('package kind (modules, layers, libraries)', () => {
  const pkg = (extra: Record<string, unknown>) => JSON.stringify({ name: 'x', ...extra });

  it('tells Nuxt modules, layers and Vue libraries from apps', () => {
    const module = ctx({
      'package.json': pkg({ main: './dist/module.mjs', devDependencies: { '@nuxt/module-builder': '^1.0.0', nuxt: '^4.0.0' } }),
      'src/module.ts': 'export default defineNuxtModule({})',
    });
    expect(module.packageKind).toBe('nuxt-module');
    const layer = ctx({ 'package.json': pkg({ main: './nuxt.config.ts', dependencies: { '@nuxt/ui': '^4.0.0' } }), 'nuxt.config.ts': 'export default defineNuxtConfig({})' });
    expect(layer.packageKind).toBe('nuxt-layer');
    const lib = ctx({ 'package.json': pkg({ module: './dist/index.js', files: ['dist'], dependencies: { '@nuxt/ui': '^4.0.0' } }), 'src/Table.vue': sfc('<UTable />') }, 'vue-spa');
    expect(lib.packageKind).toBe('library');
    const unbuild = ctx({ 'package.json': pkg({ private: true, devDependencies: { unbuild: '^3.0.0' } }), 'build.config.ts': 'export default {}', 'src/x.ts': 'export const a = 1' }, 'vue-spa');
    expect(unbuild.packageKind).toBe('library');
  });

  it('keeps apps as apps, even when they declare entry points', () => {
    const nuxtApp = ctx({ 'package.json': pkg({ private: true, dependencies: { nuxt: '^4.0.0' } }), 'nuxt.config.ts': 'export default defineNuxtConfig({})' });
    expect(nuxtApp.packageKind).toBe('app');
    // A module's playground has @nuxt/module-builder hoisted at the root, not src/module.ts.
    const playground = ctx({ 'package.json': pkg({ devDependencies: { '@nuxt/module-builder': '^1.0.0', nuxt: '^4.0.0' } }), 'app.vue': sfc('<UApp />') });
    expect(playground.packageKind).toBe('app');
    const spa = ctx({ 'package.json': pkg({ main: './dist/index.js', files: ['dist'] }), 'src/main.ts': "createApp(App).mount('#app')" }, 'vue-spa');
    expect(spa.packageKind).toBe('app');
    const html = ctx({ 'package.json': pkg({ module: './dist/index.js' }), 'index.html': '<div id="app"></div>' }, 'vue-spa');
    expect(html.packageKind).toBe('app');
    expect(ctx({ 'src/App.vue': sfc('<div />') }, 'vue-spa').packageKind).toBe('app');
    const electron = ctx({ 'package.json': pkg({ main: 'electron/main.js', files: ['dist', 'electron'], dependencies: { electron: '^38.0.0' } }), 'src/App.vue': sfc('<UApp />') }, 'vue-spa');
    expect(electron.packageKind).toBe('app');
    const aliased = ctx({ 'package.json': pkg({ main: './dist/index.js' }), 'renderer/main.ts': "import { createApp as mountVue } from 'vue'\nmountVue(App).mount('#app')" }, 'vue-spa');
    expect(aliased.packageKind).toBe('app');
  });

  it('skips app-shell checks for a package and says why', async () => {
    const files = {
      'package.json': pkg({ main: './dist/module.mjs', devDependencies: { '@nuxt/module-builder': '^1.0.0', nuxt: '^4.0.0', '@nuxt/ui': '^4.0.0' } }),
      'src/module.ts': 'export default defineNuxtModule({})',
      'src/runtime/components/AutoForm.vue': sfc('<UForm :state="s"><UInput v-model="s.a" /></UForm>'),
    };
    const summary = await runAudit(ctx(files));
    const byId = Object.fromEntries(summary.results.map((r) => [r.ruleId, r]));
    for (const id of ['FOUNDATION_001', 'FOUNDATION_002', 'FOUNDATION_004', 'FOUNDATION_005', 'FOUNDATION_006']) {
      expect(byId[id].notApplicable, id).toBe(true);
    }
    expect(summary.warnings.some((w) => w.includes('a Nuxt module'))).toBe(true);
  });
});

describe('runner and scoring', () => {
  const rule = (id: string, kind: 'check' | 'suggestion', passed: boolean, category: Rule['category'] = 'forms', na = false): Rule => ({
    id,
    name: id,
    category,
    kind,
    weight: 10,
    description: '',
    check: () => ({ ruleId: id, passed, confidence: 'high', violations: passed ? [] : [{ filePath: 'x', evidence: '', fixSuggestion: '' }], notApplicable: na }),
  });

  it('ignores suggestions when scoring', async () => {
    const summary = await runAudit(ctx({}), [rule('A', 'check', true), rule('B', 'suggestion', false)]);
    expect(summary.totalScore).toBe(100);
  });

  it('excludes not-applicable rules and re-normalizes categories', async () => {
    const summary = await runAudit(ctx({}), [
      rule('A', 'check', false, 'forms'),
      rule('B', 'check', true, 'accessibility'),
      rule('C', 'check', false, 'states', true),
    ]);
    // forms (15) failed, accessibility (25) passed → 25/40
    expect(summary.totalScore).toBe(63);
    expect(summary.categoryScores.find((c) => c.category === 'states')!.applicable).toBe(false);
  });

  it('returns 100 when no check applies', () => {
    expect(calculateScore([], [], ctx({})).totalScore).toBe(100);
  });

  it('isolates crashing rules and reports a warning', async () => {
    const boom: Rule = { ...rule('X', 'check', true), check: () => { throw new TypeError('nope'); } };
    const summary = await runAudit(ctx({}), [boom, rule('A', 'check', false)]);
    expect(summary.warnings[0]).toContain('X');
    expect(summary.results.find((r) => r.ruleId === 'X')!.notApplicable).toBe(true);
    expect(summary.totalScore).toBe(0);
  });

  it('filters nuxt-only rules on vue-spa and honors ignore list', async () => {
    const nuxtOnly: Rule = { ...rule('N', 'check', false), framework: 'nuxt' };
    const summary = await runAudit(ctx({}, 'vue-spa'), { ruleSet: [nuxtOnly, rule('A', 'check', false), rule('B', 'check', true)], ignoreRules: ['A'] });
    expect(summary.results.map((r) => r.ruleId)).toEqual(['B']);
  });
});
