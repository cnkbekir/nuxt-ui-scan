import { describe, expect, it } from 'vitest';
import { noConsoleLogsRule } from '../src/rules/production/no-console-logs.js';
import { noHardcodedUrlsRule } from '../src/rules/production/no-hardcoded-urls.js';
import { responsiveLayoutPresentRule } from '../src/rules/production/responsive-layout-present.js';
import { nuxtImageUsedRule } from '../src/rules/production/nuxt-image-used.js';
import { noInlineStylesRule } from '../src/rules/production/no-inline-styles.js';
import { semanticUiColorRule } from '../src/rules/production/semantic-ui-color.js';
import { run, runTemplate, sfc } from './helpers.js';

describe('PRODUCTION_001 no debug console calls', () => {
  it('flags console.log and console.debug with accurate line numbers', async () => {
    const r = await run(noConsoleLogsRule, {
      'src/app.vue': sfc('<div />', 'const a = 1\nconsole.log(a)'),
      'src/util.ts': 'export function f() {\n  console.debug("hi")\n}',
    });
    expect(r.violations).toHaveLength(2);
    expect(r.violations[0].line).toBe(3);
    expect(r.violations[1].line).toBe(2);
  });

  it('allows console.warn/error and ignores test/config files', async () => {
    const r = await run(noConsoleLogsRule, {
      'src/util.ts': 'console.warn("w"); console.error("e");',
      'tests/foo.test.ts': 'console.log("ok in tests")',
      'public/wasm/ort.min.mjs': 'console.log("third-party bundle")',
      'nuxt.config.ts': 'console.log("ok in config")',
    });
    expect(r.passed).toBe(true);
  });
});

describe('OG image templates and custom theme colors', () => {
  it('skips Satori/Takumi OG templates for inline styles', async () => {
    const r = await run(noInlineStylesRule, {
      'app/components/og/Card.vue': sfc('<div style="display: flex; color: #fff">x</div>'),
      'app/components/og-image/Home.takumi.vue': sfc('<div style="display: flex">x</div>'),
    });
    expect(r.passed).toBe(true);
  });

  it('accepts colors registered in ui.theme.colors as semantic aliases', async () => {
    const files = {
      'package.json': JSON.stringify({ dependencies: { '@nuxt/ui': '^3.2.0' } }),
      'nuxt.config.ts': "export default defineNuxtConfig({ ui: { theme: { colors: ['primary', 'gray', 'red'] } } })",
      'app/app.vue': sfc('<UButton color="gray">A</UButton><UBadge color="red">B</UBadge><UButton color="green">C</UButton>'),
    };
    const r = await run(semanticUiColorRule, files);
    expect(r.violations).toHaveLength(1);
    expect(r.violations[0].evidence).toContain('green');
  });
});

describe('PRODUCTION_001 Nitro server code (#16)', () => {
  const nuxtPkg = JSON.stringify({ dependencies: { nuxt: '^4.0.0', '@nuxt/ui': '^4.0.0' } });

  it('allows console.log in server/ of a Nuxt app but still flags debug-only calls there', async () => {
    const r = await run(noConsoleLogsRule, {
      'package.json': nuxtPkg,
      'nuxt.config.ts': "export default defineNuxtConfig({ modules: ['@nuxt/ui'] })",
      'server/api/purge.post.ts': "export default defineEventHandler(async (event) => {\n  console.log('[purge]', JSON.stringify(await readBody(event)))\n  console.table(rows)\n})",
      'server/middleware/log.ts': "export default defineEventHandler((e) => { console.log(e.path) })",
    });
    expect(r.violations).toHaveLength(1);
    expect(r.violations[0].evidence).toContain('console.table');
  });

  it('still flags console.log in app code and in server/ of a non-Nuxt project', async () => {
    const r = await run(noConsoleLogsRule, {
      'package.json': nuxtPkg,
      'app/pages/index.vue': sfc('<div />', "console.log('debug')"),
    });
    expect(r.violations).toHaveLength(1);
    const spa = await run(noConsoleLogsRule, { 'server/index.ts': "console.log('x')", 'src/App.vue': sfc('<div />') }, 'vue-spa');
    expect(spa.violations).toHaveLength(1);
  });
});

describe('PRODUCTION_001 logging helpers', () => {
  it("allows console calls inside the app's own log helpers, not in other functions", async () => {
    const logger = `export async function logDebug(message: string) {
  console.debug(message)
  await invoke('log_debug', { message })
}
export const logTrace = (m: string) => console.trace(m)
export function createLogger() { return { debug: (m) => console.debug(m) } }`;
    expect((await run(noConsoleLogsRule, { 'src/features/log/ipc.ts': logger }, 'vue-spa')).passed).toBe(true);
    expect((await run(noConsoleLogsRule, { 'src/save.ts': 'export function save(x) { console.log(x) }' }, 'vue-spa')).passed).toBe(false);
    const nested = `export function useActivityLogger() {
  async function syncRemote() {
    const res = await $fetch('/api/activity')
    console.log('debug response:', res)
  }
  return { syncRemote }
}`;
    expect((await run(noConsoleLogsRule, { 'src/composables/activity.ts': nested }, 'vue-spa')).passed).toBe(false);
    for (const fn of ['catalog', 'login', 'logout', 'logEvent']) {
      expect((await run(noConsoleLogsRule, { 'src/a.ts': `export function ${fn}(x) { console.log(x) }` }, 'vue-spa')).passed, fn).toBe(false);
    }
  });
});

describe('PRODUCTION_001 file scope', () => {
  it('ignores console output of CLI tools in cli/ and bin/', async () => {
    const r = await run(noConsoleLogsRule, {
      'cli/commands/stats.ts': 'console.log("12 posts")',
      'bin/run.js': 'console.log("done")',
    });
    expect(r.passed).toBe(true);
  });

  it('ignores standalone e2e scripts but not names that only end in -test', async () => {
    const r = await run(noConsoleLogsRule, {
      'llama-e2e.mjs': 'console.log("step 1")',
      'app/utils/speed-test.ts': 'console.log("x")',
    });
    expect(r.violations.map((v) => v.filePath)).toEqual([expect.stringContaining('speed-test.ts')]);
  });

  it('allows console.log in Nuxt modules and server-only .ts modules, not in client modules', async () => {
    const r = await run(noConsoleLogsRule, {
      'src/module.ts': 'import { defineNuxtModule } from "@nuxt/kit"\nexport default defineNuxtModule({ setup() { console.log("admin routes added") } })',
      'lib/auth.ts': 'import { betterAuth } from "better-auth"\nexport const auth = betterAuth({ hooks: { after: () => console.log("signed in") } })',
      'lib/auth-client.ts': 'import { createAuthClient } from "better-auth/vue"\nconsole.log("client")',
      'src/module-debug.ts': 'import { defineNuxtModule } from "@nuxt/kit"\nconsole.debug("x")',
    });
    expect(r.violations.map((v) => v.filePath.replace('/project/', '')).sort()).toEqual(['lib/auth-client.ts', 'src/module-debug.ts']);
  });
});

describe('PRODUCTION_002 no hardcoded API URLs', () => {
  it('allows fixed third-party APIs in server code but flags local hosts there', async () => {
    const r = await run(noHardcodedUrlsRule, {
      'server/api/stats.get.ts': 'export default defineEventHandler(() => $fetch("https://api.npm-stat.com/downloads"))',
      'modules/catalog.ts': 'await fetch("https://api.nuxt.com/modules")',
      'server/utils/backend.ts': 'export const get = () => $fetch("http://localhost:8000/users")',
    });
    expect(r.violations).toHaveLength(1);
    expect(r.violations[0].filePath).toContain('backend.ts');
  });

  it('treats .ts modules that import server-only packages as server code', async () => {
    const r = await run(noHardcodedUrlsRule, {
      'layers/auth/lib/auth.ts':
        'import { betterAuth } from "better-auth"\nimport { useDrizzle } from "#layers/db/server/utils/drizzle"\nexport const me = () => $fetch("https://api.linkedin.com/v2/userinfo")',
      'app/lib/auth-client.ts': 'import { createAuthClient } from "better-auth/vue"\nexport const me = () => $fetch("https://api.example.com/me")',
      'app/lib/auth-client2.ts': 'import { createAuthClient } from "@better-auth/client"\nexport const me = () => $fetch("https://api.example.com/me")',
      'app/composables/useOrder.ts': 'import { STATUS } from "~/server/constants"\nexport const load = () => $fetch("https://api.example.com/orders")',
      'app/utils/types.ts': 'import type { H3Event } from "h3"\nexport const load = () => $fetch("https://api.example.com/items")',
      'app/lib/local.ts': 'import { readFile } from "node:fs/promises"\nexport const get = () => $fetch("http://localhost:3001/x")',
    });
    expect(r.violations.map((v) => v.filePath.replace('/project/', '')).sort()).toEqual(['app/composables/useOrder.ts', 'app/lib/auth-client.ts', 'app/lib/auth-client2.ts', 'app/lib/local.ts', 'app/utils/types.ts']);
  });

  it('ignores generated clients and the Nuxt UI template mock API', async () => {
    const r = await run(noHardcodedUrlsRule, {
      'app/client/client.gen.ts': 'export const client = createClient({ baseUrl: "http://localhost:8080" })',
      'app/pages/inbox.vue': sfc('<div />', 'const { data } = await useFetch("https://dashboard-template.nuxt.dev/api/mails")'),
      'app/composables/useVersion.ts': 'export const v = () => $fetch("https://registry.npmjs.org/nuxt")',
    });
    expect(r.passed).toBe(true);
  });

  it('flags hardcoded URLs in fetchers and baseURL options', async () => {
    const r = await run(noHardcodedUrlsRule, {
      'src/api.ts': 'fetch("https://api.example.com/users")\nconst c = { baseURL: "https://api.example.com" }',
      'src/app.vue': sfc('<div />', 'useFetch("https://api.example.com/items")\naxios.get("https://api.example.com/v1")'),
    });
    expect(r.violations).toHaveLength(4);
  });

  it('ignores allowlisted domains and test/config files', async () => {
    const r = await run(noHardcodedUrlsRule, {
      'src/app.vue': sfc('<div />', 'fetch("https://fonts.googleapis.com/css2")\nfetch("https://github.com/nuxt/ui")'),
      'nuxt.config.ts': 'export default { runtimeConfig: { public: { apiBase: "https://api.example.com" } } }',
      'tests/api.test.ts': 'fetch("https://api.example.com/test")',
    });
    expect(r.passed).toBe(true);
  });
});

describe('PRODUCTION_003 responsive layout (suggestion)', () => {
  it('is n/a for a browser extension popup', async () => {
    const files = { 'package.json': JSON.stringify({ devDependencies: { wxt: '^0.20.0' } }), 'App.vue': sfc('<div class="flex" />') };
    expect((await run(responsiveLayoutPresentRule, files)).notApplicable).toBe(true);
  });

  it('passes when Nuxt UI layout components provide the breakpoints', async () => {
    expect((await runTemplate(responsiveLayoutPresentRule, '<UHeader /><UPageHero title="Hi" />')).passed).toBe(true);
  });

  it('passes with responsive classes/media queries and suggests otherwise', async () => {
    expect((await runTemplate(responsiveLayoutPresentRule, '<div class="grid md:grid-cols-2" />')).passed).toBe(true);
    expect((await runTemplate(responsiveLayoutPresentRule, '<div class="flex" />')).passed).toBe(false);
  });
});

describe('PRODUCTION_004 NuxtImg suggestion (nuxt only)', () => {
  it.each([
    ['<picture><source :srcset="a.srcset"><img :src="b.src" alt=""></picture>', ''],
    ['<img :src="img.src" :srcset="img.srcset" alt="">', ''],
    ['<img :src="landscape" alt="">', 'const $img = useImage()'],
    ['<img :src="getFaviconUrl(source.url)" alt="">', ''],
  ])('skips images that are already optimized or cannot be: %s', async (tpl, script) => {
    expect((await run(nuxtImageUsedRule, { 'app.vue': sfc(tpl, script) }, 'nuxt')).notApplicable).toBe(true);
  });

  it.each([
    '<img src="/img/logo.svg" alt="Logo">',
    '<img src="https://cdn.example.com/logo.svg?v=2" alt="Logo">',
    '<img :src="`/logos/${name}.svg`" alt="Logo">',
    `<img :src="isDark ? '/logo-light.svg' : '/logo-dark.svg'" alt="Logo">`,
    '<img src="data:image/png;base64,iVBORw0KGgo=" alt="">',
    '<img src="https://img.shields.io/github/stars/nuxt/ui" alt="Stars">',
  ])('skips vector files, inline data and generated badges: %s', async (tpl) => {
    expect((await run(nuxtImageUsedRule, { 'app.vue': sfc(tpl) }, 'nuxt')).notApplicable).toBe(true);
  });

  it.each([
    `<img :src="isSelfHosted ? instanceLogoUrl : '/img/logo.svg'" alt="Logo">`,
    `<img :src="hasPhoto ? '/photo.jpg' : '/placeholder.svg'" alt="">`,
    '<img :src="`/logos/${name}.svg.png`" alt="">',
    '<img :src="item.svgPreview" alt="">',
  ])('still suggests NuxtImg when the source can be a raster image: %s', async (tpl) => {
    const pkg = JSON.stringify({ dependencies: { nuxt: '^4.0.0', '@nuxt/image': '^2.0.0' } });
    expect((await run(nuxtImageUsedRule, { 'app.vue': sfc(tpl), 'package.json': pkg }, 'nuxt')).passed).toBe(false);
  });

  it('is n/a on vue-spa or when no raw img exists', async () => {
    expect((await run(nuxtImageUsedRule, { 'app.vue': sfc('<img src="/a.png" alt="a">') }, 'vue-spa')).notApplicable).toBe(true);
    expect((await run(nuxtImageUsedRule, { 'app.vue': sfc('<NuxtImg src="/a.png" alt="a" />') }, 'nuxt')).notApplicable).toBe(true);
  });

  it('suggests NuxtImg when raw img is used in Nuxt', async () => {
    const r = await run(nuxtImageUsedRule, { 'app.vue': sfc('<img src="/a.png" alt="a">') }, 'nuxt');
    expect(r.passed).toBe(false);
    expect(r.violations).toHaveLength(1);
  });
});

describe('PRODUCTION_005 vector artwork', () => {
  it('ignores fills on shapes inside an <svg>, not on the svg or HTML elements', async () => {
    const logo = '<svg viewBox="0 0 24 24"><g><polygon points="1 2 3" style="fill: #4285f4" /><path d="M0 0" style="stroke: #669df6" /></g></svg>';
    expect((await runTemplate(noInlineStylesRule, logo)).passed).toBe(true);
    expect((await runTemplate(noInlineStylesRule, '<svg style="width: 24px"><path d="M0 0" /></svg>')).passed).toBe(false);
    const html = '<svg viewBox="0 0 200 100"><foreignObject width="200" height="100"><div style="background-color: #fff">Label</div></foreignObject></svg>';
    expect((await runTemplate(noInlineStylesRule, html)).passed).toBe(false);
    expect((await runTemplate(noInlineStylesRule, '<div style="color: #f00">x</div>')).passed).toBe(false);
  });
});

describe('PRODUCTION_005 no static inline styles', () => {
  it('still checks a page that only renders an email', async () => {
    const page = "import { render } from '@vue-email/components'\nimport Welcome from '~/emails/Welcome.vue'";
    expect((await runTemplate(noInlineStylesRule, '<UCard style="padding: 24px">Preview</UCard>', page)).passed).toBe(false);
  });

  it('allows inline styles in email templates only', async () => {
    const tpl = '<Html><Text style="color: #374151; margin: 0">Hi</Text></Html>';
    expect((await runTemplate(noInlineStylesRule, tpl, "import { Html, Text } from '@vue-email/components'")).passed).toBe(true);
    expect((await runTemplate(noInlineStylesRule, tpl, "import { Html, Text } from './components'")).passed).toBe(false);
  });

  it('allows styles whose colors come from theme tokens, but not raw colors', async () => {
    const token = '<div style="background: radial-gradient(ellipse at center, color-mix(in oklch, var(--ui-primary) 6%, transparent) 0%, transparent 70%);" />';
    expect((await runTemplate(noInlineStylesRule, token)).passed).toBe(true);
    expect((await runTemplate(noInlineStylesRule, '<div style="background: linear-gradient(var(--ui-primary), #ff0000)" />')).passed).toBe(false);
    expect((await runTemplate(noInlineStylesRule, '<div style="background: linear-gradient(var(--ui-primary), red)" />')).passed).toBe(false);
    expect((await runTemplate(noInlineStylesRule, '<div style="padding: 24px var(--gap)" />')).passed).toBe(false);
  });

  it('flags static style and allows dynamic :style and CSS custom properties', async () => {
    expect((await runTemplate(noInlineStylesRule, '<div style="color: red" />')).passed).toBe(false);
    expect((await runTemplate(noInlineStylesRule, '<div :style="{ color }" />')).passed).toBe(true);
    expect((await runTemplate(noInlineStylesRule, '<div style="--tw-gradient-via-position: 62%; --accent: #fff" />')).passed).toBe(true);
  });

  it('allows properties that have no utility class and no color, unless mixed with one that has', async () => {
    expect((await runTemplate(noInlineStylesRule, '<span style="animation-delay: 0.2s" />')).passed).toBe(true);
    expect((await runTemplate(noInlineStylesRule, '<div style="grid-area: logo" />')).passed).toBe(true);
    expect((await runTemplate(noInlineStylesRule, '<li style="content-visibility: auto; contain-intrinsic-size: 0 32px" />')).passed).toBe(true);
    expect((await runTemplate(noInlineStylesRule, '<UPageHero style="zoom: 0.85" />')).passed).toBe(true);
    expect((await runTemplate(noInlineStylesRule, '<div style="grid-area: logo; color: red" />')).passed).toBe(false);
  });
});

describe('PRODUCTION_006 semantic Nuxt UI color props', () => {
  it('is n/a when no Nuxt UI component has a static color prop', async () => {
    expect((await runTemplate(semanticUiColorRule, '<UButton :color="c" label="Go" />')).notApplicable).toBe(true);
  });

  it('flags raw Tailwind colors and passes semantic colors', async () => {
    const r = await runTemplate(semanticUiColorRule, '<UButton color="red" label="Delete" /><UBadge color="gray" label="Draft" />');
    expect(r.passed).toBe(false);
    expect(r.violations).toHaveLength(2);
    expect(r.violations[0].fixSuggestion).toContain('color="error"');
    expect(r.violations[1].fixSuggestion).toContain('color="neutral"');

    expect((await runTemplate(semanticUiColorRule, '<UButton color="error" label="Delete" /><UBadge color="neutral" label="Draft" />')).passed).toBe(true);
  });
});
