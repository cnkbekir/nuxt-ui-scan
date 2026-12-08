import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createContext } from '../src/core/context.js';
import { applyEditsToContent, applyFixes, computeFixes } from '../src/core/fixer.js';
import { ctx, sfc } from './helpers.js';

describe('auto-fixer', () => {
  it('computes and applies safe edits for Vue SFC and TS files in memory', () => {
    const vueSource = sfc(
      [
        '  <UModal v-model="open" title="Edit">',
        '    <UInput v-model="state.email" />',
        '    <UInput v-model="state.url" type="text" />',
        '    <UButton color="red" label="Delete" />',
        '  </UModal>',
      ].join('\n'),
      [
        'const open = ref(false)',
        'console.log("debug", open.value)',
        'console.warn("keep")',
      ].join('\n')
    );
    const tsSource = [
      'export function run() {',
      '  console.debug("trace")',
      '  return 42',
      '}',
      '',
    ].join('\n');

    const auditCtx = ctx({ 'src/App.vue': vueSource, 'src/util.ts': tsSource });
    const fixes = computeFixes(auditCtx);

    expect(fixes).toHaveLength(2);

    const vueFix = fixes.find((f) => f.relativePath === 'src/App.vue')!;
    const updatedVue = applyEditsToContent(vueFix.content, vueFix.edits);
    expect(updatedVue).toContain('<UModal v-model:open="open" title="Edit">');
    expect(updatedVue).toContain('<UInput type="email" v-model="state.email" />');
    expect(updatedVue).toContain('<UInput v-model="state.url" type="url" />');
    expect(updatedVue).toContain('<UButton color="error" label="Delete" />');
    expect(updatedVue).not.toContain('console.log');
    expect(updatedVue).toContain('console.warn("keep")');

    const tsFix = fixes.find((f) => f.relativePath === 'src/util.ts')!;
    const updatedTs = applyEditsToContent(tsFix.content, tsFix.edits);
    expect(updatedTs).toBe(['export function run() {', '  return 42', '}', ''].join('\n'));
  });

  it('respects ignoreRules', () => {
    const auditCtx = ctx({
      'src/App.vue': sfc('<UModal v-model="open" title="T" /><UButton color="red" label="X" />'),
    });
    const fixes = computeFixes(auditCtx, ['INTERACTION_006']);
    expect(fixes).toHaveLength(1);
    expect(fixes[0].edits.map((e) => e.ruleId)).toEqual(['PRODUCTION_006']);
  });

  it('supports dry-run and real disk writes via applyFixes', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nuxt-ui-scan-fix-'));
    try {
      const vuePath = path.join(tmpDir, 'App.vue');
      const original = sfc('<UModal v-model="open" title="T"><UButton color="gray" label="Close" /></UModal>');
      fs.writeFileSync(vuePath, original, 'utf-8');

      const auditCtx = await createContext(tmpDir, 'vue-spa');
      const fixes = computeFixes(auditCtx);

      const preview = applyFixes(fixes, true);
      expect(preview.filesChanged).toBe(1);
      expect(preview.fixesApplied).toBe(2);
      expect(fs.readFileSync(vuePath, 'utf-8')).toBe(original);

      const applied = applyFixes(fixes, false);
      expect(applied.filesChanged).toBe(1);
      expect(applied.fixesApplied).toBe(2);
      const after = fs.readFileSync(vuePath, 'utf-8');
      expect(after).toContain('v-model:open="open"');
      expect(after).toContain('color="neutral"');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('auto-fixer only edits what the rules report (#19)', () => {
  const nuxtPkg = JSON.stringify({ dependencies: { nuxt: '^4.0.0', '@nuxt/ui': '^4.0.0' } });

  it('leaves console.log in Nitro server code alone, as PRODUCTION_001 does', () => {
    const files = {
      'package.json': nuxtPkg,
      'nuxt.config.ts': "export default defineNuxtConfig({ modules: ['@nuxt/ui'] })",
      'server/api/purge.post.ts': [
        'export default defineEventHandler(async (event) => {',
        '  const options = await readBody(event)',
        "  // Structured log line picked up by the platform's log drain",
        "  console.log('[purge]', JSON.stringify(options))",
        '  setResponseStatus(event, 204)',
        '  return null',
        '})',
        '',
      ].join('\n'),
    };
    expect(computeFixes(ctx(files))).toHaveLength(0);
    // Debug-only calls there are reported, so they are still fixed.
    const withTable = { ...files, 'server/api/rows.get.ts': 'export default defineEventHandler(() => {\n  console.table(rows)\n  return rows\n})\n' };
    expect(computeFixes(ctx(withTable)).map((f) => f.relativePath)).toEqual(['server/api/rows.get.ts']);
  });

  it("leaves the app's logging helpers and registered theme colors alone", () => {
    const logger = 'export async function logDebug(message: string) {\n  console.debug(message)\n  await invoke("log_debug", { message })\n}\n';
    expect(computeFixes(ctx({ 'src/log.ts': logger }, 'vue-spa'))).toHaveLength(0);
    const colors = {
      'package.json': nuxtPkg,
      'nuxt.config.ts': "export default defineNuxtConfig({ modules: ['@nuxt/ui'], ui: { theme: { colors: ['gray'] } } })",
      'app/components/A.vue': sfc('  <UButton color="gray" label="Cancel" />'),
    };
    expect(computeFixes(ctx(colors))).toHaveLength(0);
  });

  it('applies no fix for an ignored rule', () => {
    const app = { 'src/util.ts': 'export function run() {\n  console.log("x")\n}\n' };
    expect(computeFixes(ctx(app, 'vue-spa'))).toHaveLength(1);
    expect(computeFixes(ctx(app, 'vue-spa'), ['PRODUCTION_001'])).toHaveLength(0);
  });
});
