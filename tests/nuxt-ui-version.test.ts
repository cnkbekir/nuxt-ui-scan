import { describe, expect, it } from 'vitest';
import { detectNuxtUiMajor } from '../src/core/context.js';
import { computeFixes } from '../src/core/fixer.js';
import { runAudit } from '../src/core/runner.js';
import { ctx, sfc } from './helpers.js';

const pkg = (deps: Record<string, string>) => JSON.stringify({ dependencies: { nuxt: '^3.0.0', ...deps } });

const MODAL = sfc('<UModal v-model="open"><UButton color="gray" label="Close" /></UModal>', 'const open = ref(false)');

describe('detectNuxtUiMajor', () => {
  it.each([
    ['^2.14.2', 2],
    ['~3.1.0', 3],
    ['4.10.0', 4],
    ['>=4.0.0', 4],
    ['npm:@nuxt/ui@^3.2.0', 3],
  ])('reads %s as v%i', (spec, major) => {
    expect(detectNuxtUiMajor({ dependencies: { '@nuxt/ui': spec } })).toBe(major);
  });

  it('returns undefined when the range has no version', () => {
    expect(detectNuxtUiMajor({ dependencies: { '@nuxt/ui': 'workspace:*' } })).toBeUndefined();
    expect(detectNuxtUiMajor({ dependencies: { '@nuxt/ui': 'latest' } })).toBeUndefined();
    expect(detectNuxtUiMajor(undefined)).toBeUndefined();
  });

  it('maps Nuxt UI Pro v1 to Nuxt UI v2', () => {
    expect(detectNuxtUiMajor({ dependencies: { '@nuxt/ui-pro': '^1.4.0' } })).toBe(2);
    expect(detectNuxtUiMajor({ devDependencies: { '@nuxt/ui-pro': '^3.1.0' } })).toBe(3);
  });
});

describe('Nuxt UI v2 projects', () => {
  it('skips v3+ rules and says so in the warnings', async () => {
    const summary = await runAudit(ctx({ 'package.json': pkg({ '@nuxt/ui': '^2.14.2' }), 'app.vue': MODAL }));
    const ids = summary.results.map((r) => r.ruleId);
    for (const id of ['INTERACTION_006', 'PRODUCTION_006', 'FOUNDATION_001', 'FOUNDATION_008', 'A11Y_008']) {
      expect(ids).not.toContain(id);
    }
    expect(summary.warnings.join(' ')).toContain('Nuxt UI v2 detected');
  });

  it('still runs the v3+ rules on Nuxt UI v4', async () => {
    const summary = await runAudit(ctx({ 'package.json': pkg({ '@nuxt/ui': '^4.13.1' }), 'app.vue': MODAL }));
    const modal = summary.results.find((r) => r.ruleId === 'INTERACTION_006');
    expect(modal?.passed).toBe(false);
    expect(summary.warnings.join(' ')).not.toContain('detected');
  });

  it('does not auto-fix v-model or colors in a v2 project', () => {
    const fixes = computeFixes(ctx({ 'package.json': pkg({ '@nuxt/ui': '^2.14.2' }), 'app.vue': MODAL }));
    const ruleIds = fixes.flatMap((f) => f.edits.map((e) => e.ruleId));
    expect(ruleIds).not.toContain('INTERACTION_006');
    expect(ruleIds).not.toContain('PRODUCTION_006');
  });
});

describe('OG image templates', () => {
  it('are not checked by template rules', async () => {
    const summary = await runAudit(
      ctx({
        'package.json': pkg({ '@nuxt/ui': '^4.0.0' }),
        'components/OgImage/OgImagePage.vue': sfc('<div><img src="/logo.svg"></div>'),
      })
    );
    const alt = summary.results.find((r) => r.ruleId === 'A11Y_002');
    expect(alt?.violations ?? []).toHaveLength(0);
  });
});
