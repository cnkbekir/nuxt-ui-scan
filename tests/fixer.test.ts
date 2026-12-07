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
