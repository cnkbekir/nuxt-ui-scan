import { describe, expect, it } from 'vitest';
import { uAppExistsRule } from '../src/rules/foundation/u-app-exists.js';
import { errorBoundaryRule } from '../src/rules/foundation/error-boundary.js';
import { nuxtConfigModulesRule } from '../src/rules/foundation/nuxt-config-modules.js';
import { faviconPresentRule } from '../src/rules/foundation/favicon-present.js';
import { notFoundPageRule } from '../src/rules/foundation/not-found-page.js';
import { metadataConfiguredRule } from '../src/rules/foundation/metadata-configured.js';
import { colorModeConfiguredRule } from '../src/rules/foundation/color-mode-configured.js';
import { nuxtUiCssImportRule } from '../src/rules/foundation/nuxt-ui-css-import.js';
import { run, sfc } from './helpers.js';

describe('FOUNDATION_001 UApp wrapper', () => {
  it('passes with <UApp> or <u-app>', async () => {
    expect((await run(uAppExistsRule, { 'app.vue': sfc('<UApp><NuxtPage /></UApp>') })).passed).toBe(true);
    expect((await run(uAppExistsRule, { 'src/App.vue': sfc('<u-app><RouterView /></u-app>') })).passed).toBe(true);
  });

  it('fails when missing and is n/a without vue files', async () => {
    expect((await run(uAppExistsRule, { 'app.vue': sfc('<NuxtPage />') })).passed).toBe(false);
    expect((await run(uAppExistsRule, { 'package.json': '{}' })).notApplicable).toBe(true);
  });
});

describe('FOUNDATION_002 error handling', () => {
  it('passes in Nuxt with error.vue, app/error.vue, or NuxtErrorBoundary', async () => {
    expect((await run(errorBoundaryRule, { 'error.vue': sfc('<UError :error="error" />') }, 'nuxt')).passed).toBe(true);
    expect((await run(errorBoundaryRule, { 'app/error.vue': sfc('<UError :error="error" />') }, 'nuxt')).passed).toBe(true);
    expect((await run(errorBoundaryRule, { 'app.vue': sfc('<NuxtErrorBoundary><NuxtPage /></NuxtErrorBoundary>') }, 'nuxt')).passed).toBe(true);
  });

  it('fails in Nuxt without error boundary', async () => {
    expect((await run(errorBoundaryRule, { 'app.vue': sfc('<NuxtPage />') }, 'nuxt')).passed).toBe(false);
  });

  it('passes in Vue SPA with app.config.errorHandler or onErrorCaptured', async () => {
    expect((await run(errorBoundaryRule, { 'src/main.ts': 'app.config.errorHandler = (err) => {}' }, 'vue-spa')).passed).toBe(true);
    expect((await run(errorBoundaryRule, { 'src/App.vue': sfc('<RouterView />', 'onErrorCaptured(() => {})') }, 'vue-spa')).passed).toBe(true);
  });

  it('fails in Vue SPA without error handler', async () => {
    expect((await run(errorBoundaryRule, { 'src/main.ts': 'createApp(App).mount("#app")' }, 'vue-spa')).passed).toBe(false);
  });
});

describe('FOUNDATION_002 error-tracking SDKs (#15)', () => {
  const pkg = (deps: Record<string, string>) => JSON.stringify({ dependencies: { vue: '^3.5.0', '@nuxt/ui': '^4.0.0', ...deps } });

  it('accepts Sentry.init({ app }) from @sentry/vue, also from a helper module', async () => {
    const main = "import * as Sentry from '@sentry/vue'\nconst app = createApp(App)\nSentry.init({ app, dsn: import.meta.env.VITE_SENTRY_DSN })\napp.mount('#app')";
    expect((await run(errorBoundaryRule, { 'package.json': pkg({ '@sentry/vue': '^10.0.0' }), 'src/main.ts': main }, 'vue-spa')).passed).toBe(true);
    const helper = "import { init } from '@sentry/vue'\nexport function setupSentry(vueApp) { init({ app: vueApp, dsn }) }";
    expect((await run(errorBoundaryRule, { 'package.json': pkg({ '@sentry/vue': '^10.0.0' }), 'src/plugins/sentry.ts': helper }, 'vue-spa')).passed).toBe(true);
  });

  it("accepts Bugsnag's Vue plugin", async () => {
    const main = "const app = createApp(App)\napp.use(Bugsnag.getPlugin('vue'))";
    expect((await run(errorBoundaryRule, { 'package.json': pkg({ '@bugsnag/js': '^8.0.0', '@bugsnag/plugin-vue': '^8.0.0' }), 'src/main.ts': main }, 'vue-spa')).passed).toBe(true);
  });

  it('still fails without the Vue SDK or without passing the app', async () => {
    const noApp = "Sentry.init({ dsn })";
    expect((await run(errorBoundaryRule, { 'package.json': pkg({ '@sentry/vue': '^10.0.0' }), 'src/main.ts': noApp }, 'vue-spa')).passed).toBe(false);
    const otherSdk = "Sentry.init({ app, dsn })";
    expect((await run(errorBoundaryRule, { 'package.json': pkg({ '@sentry/browser': '^10.0.0' }), 'src/main.ts': otherSdk }, 'vue-spa')).passed).toBe(false);
  });
});

describe('FOUNDATION_003 Nuxt UI installed and registered', () => {
  it('is n/a without package.json and fails if dependency is missing', async () => {
    expect((await run(nuxtConfigModulesRule, { 'app.vue': sfc('<div />') })).notApplicable).toBe(true);
    expect((await run(nuxtConfigModulesRule, { 'package.json': JSON.stringify({ dependencies: { nuxt: '^4.0.0' } }) })).passed).toBe(false);
  });

  it('checks nuxt.config modules in Nuxt', async () => {
    const pkg = JSON.stringify({ dependencies: { nuxt: '^4.0.0', '@nuxt/ui': '^4.0.0' } });
    expect((await run(nuxtConfigModulesRule, { 'package.json': pkg, 'nuxt.config.ts': "export default defineNuxtConfig({ modules: ['@nuxt/ui'] })" })).passed).toBe(true);
    expect((await run(nuxtConfigModulesRule, { 'package.json': pkg, 'nuxt.config.ts': 'export default defineNuxtConfig({ modules: [] })' })).passed).toBe(false);
  });

  it('checks vite.config plugin in Vue SPA', async () => {
    const pkg = JSON.stringify({ dependencies: { vue: '^3.5.0', '@nuxt/ui': '^4.0.0' } });
    expect((await run(nuxtConfigModulesRule, { 'package.json': pkg, 'vite.config.ts': "import ui from '@nuxt/ui/vite'\nexport default { plugins: [ui()] }" })).passed).toBe(true);
    expect((await run(nuxtConfigModulesRule, { 'package.json': pkg, 'vite.config.ts': 'export default { plugins: [] }' })).passed).toBe(false);
  });
});

describe('FOUNDATION_004 favicon present', () => {
  it('is n/a for a desktop app, but not for one that is also served on the web', async () => {
    const files = (config: string) => ({ 'package.json': JSON.stringify({ dependencies: { '@tauri-apps/api': '^2.0.0', nuxt: '^4.0.0' } }), 'nuxt.config.ts': `export default defineNuxtConfig(${config})`, 'app.vue': sfc('<UApp />') });
    expect((await run(faviconPresentRule, files('{ ssr: false }'), 'nuxt')).notApplicable).toBe(true);
    expect((await run(faviconPresentRule, files('{}'), 'nuxt')).passed).toBe(false);
  });

  it.each([
    { 'public/favicon.ico': '' },
    { 'public/favicon.svg': '' },
    { 'index.html': '<head><link rel="icon" href="/icon.svg"></head>' },
    { 'app.vue': sfc('<div />', 'useHead({ link: [{ rel: "icon", href: "/f.png" }] })') },
    { 'nuxt.config.ts': "export default defineNuxtConfig({ app: { head: { link: [{ rel: 'icon', href: '/f.ico' }] } } })" },
  ])('passes when favicon is configured', async (files) => {
    expect((await run(faviconPresentRule, files)).passed).toBe(true);
  });

  it('fails when no favicon exists', async () => {
    expect((await run(faviconPresentRule, { 'app.vue': sfc('<div />') })).passed).toBe(false);
  });

  it('reads the favicon and title from a Rails + Inertia ERB layout', async () => {
    const erb = '<html><head><title><%= content_for(:title) || "MDArena" %></title><link rel="icon" href="/icon.svg" type="image/svg+xml"></head></html>';
    const files = { 'app/views/layouts/application.html.erb': erb, 'app/frontend/App.vue': sfc('<div />') };
    expect((await run(faviconPresentRule, files, 'vue-spa')).passed).toBe(true);
    expect((await run(metadataConfiguredRule, files, 'vue-spa')).passed).toBe(true);
  });
});

describe('browser extensions and render functions', () => {
  it('accepts UApp rendered with h()', async () => {
    const kit = "import { UApp } from '@nuxt/ui/components'\nexport const wrap = (c) => h(UApp, null, () => h(c))";
    expect((await run(uAppExistsRule, { 'src/kits/nuxtUi.ts': kit, 'src/Demo.vue': sfc('<div />') }, 'vue-spa')).passed).toBe(true);
    const testOnly = { 'tests/MyDialog.test.ts': 'mount({ render: () => h(UApp, () => h(MyDialog)) })', 'src/App.vue': sfc('<div />', '// h(UApp, () => h(App))') };
    expect((await run(uAppExistsRule, testOnly, 'vue-spa')).passed).toBe(false);
  });

  it('does not ask an extension for a favicon, and reads titles from WXT entrypoints', async () => {
    const pkg = JSON.stringify({ dependencies: { vue: '^3.5.0', '@nuxt/ui': '^4.0.0' }, devDependencies: { wxt: '^0.20.0' } });
    expect((await run(faviconPresentRule, { 'package.json': pkg, 'entrypoints/popup/App.vue': sfc('<UApp />') }, 'vue-spa')).notApplicable).toBe(true);
    const title = await run(metadataConfiguredRule, {
      'package.json': pkg,
      'entrypoints/popup/index.html': '<html><head><title>Popup</title></head><body><div id="app"></div></body></html>',
      'entrypoints/popup/App.vue': sfc('<UApp />'),
    }, 'vue-spa');
    expect(title.passed).toBe(true);
  });
});

describe('FOUNDATION_005 404 page', () => {
  it('passes with catch-all page, Nuxt error.vue, or SPA router catchAll', async () => {
    expect((await run(notFoundPageRule, { 'pages/[...slug].vue': sfc('<div />') }, 'nuxt')).passed).toBe(true);
    expect((await run(notFoundPageRule, { 'error.vue': sfc('<div />') }, 'nuxt')).passed).toBe(true);
    expect((await run(notFoundPageRule, { 'src/router/index.ts': "const routes = [{ path: '/:pathMatch(.*)*', component: NotFound }]" }, 'vue-spa')).passed).toBe(true);
  });

  it('fails when missing', async () => {
    expect((await run(notFoundPageRule, { 'app.vue': sfc('<div />') }, 'nuxt')).passed).toBe(false);
    expect((await run(notFoundPageRule, { 'src/router/index.ts': 'const routes = []' }, 'vue-spa')).passed).toBe(false);
  });

  it('does not apply to a Tauri or Electron desktop app', async () => {
    const tauri = JSON.stringify({ dependencies: { nuxt: '^4.0.0', '@nuxt/ui': '^4.0.0', '@tauri-apps/api': '^2.0.0' } });
    expect((await run(notFoundPageRule, { 'package.json': tauri, 'app/app.vue': sfc('<UApp />') }, 'nuxt')).notApplicable).toBe(true);
    const plugins = JSON.stringify({ dependencies: { nuxt: '^4.0.0', '@tauri-apps/plugin-os': '~2.4.0' } });
    expect((await run(notFoundPageRule, { 'package.json': plugins, 'app/app.vue': sfc('<UApp />') }, 'nuxt')).notApplicable).toBe(true);
  });

  it('still applies to a desktop app that also serves the web with SSR', async () => {
    const tauri = JSON.stringify({ dependencies: { nuxt: '^4.0.0', '@nuxt/ui': '^4.0.0', '@tauri-apps/api': '^2.0.0' } });
    const files = (config: string) => ({ 'package.json': tauri, 'nuxt.config.ts': config, 'app/app.vue': sfc('<UApp />') });
    expect((await run(notFoundPageRule, files('export default defineNuxtConfig({ ssr: false })'), 'nuxt')).notApplicable).toBe(true);
    const hybrid = await run(notFoundPageRule, files("export default defineNuxtConfig({ modules: ['@nuxt/ui'] /* ssr: false */ })"), 'nuxt');
    expect(hybrid.notApplicable).toBeFalsy();
    const routeOnly = await run(notFoundPageRule, files("export default defineNuxtConfig({ routeRules: { '/app/**': { ssr: false } } })"), 'nuxt');
    expect(routeOnly.notApplicable).toBeFalsy();
    const meta = await run(metadataConfiguredRule, files("export default defineNuxtConfig({ modules: ['@nuxt/ui'] })"), 'nuxt');
    expect(meta.notApplicable).toBeFalsy();
  });

  it('does not apply to an SPA without a client router (widget, extension popup)', async () => {
    // vue-router is installed as @nuxt/ui's peer, but the popup never creates a router.
    const popup = JSON.stringify({ dependencies: { vue: '^3.5.0', '@nuxt/ui': '^4.0.0', 'vue-router': '^4.5.0', wxt: '^0.20.0' } });
    expect((await run(notFoundPageRule, { 'package.json': popup, 'entrypoints/popup/App.vue': sfc('<UApp />') }, 'vue-spa')).notApplicable).toBe(true);
    const shared = { 'package.json': popup, 'src/App.vue': sfc('<component :is="RouterView" />', "import { RouterView } from 'vue-router'") };
    expect((await run(notFoundPageRule, shared, 'vue-spa')).passed).toBe(false);
    const routed = JSON.stringify({ dependencies: { vue: '^3.5.0', 'vue-router': '^4.5.0' } });
    const router = "export default createRouter({ history: createWebHistory(), routes: [{ path: '/', component: Home }] })";
    expect((await run(notFoundPageRule, { 'package.json': routed, 'src/router/index.ts': router }, 'vue-spa')).passed).toBe(false);
  });
});

describe('FOUNDATION_006 metadata configured', () => {
  it.each([
    { 'app.vue': sfc('<div />', 'useSeoMeta({ title: "Home" })') },
    { 'app.vue': sfc('<div />', 'useHead({ title: "Home" })') },
    { 'nuxt.config.ts': 'export default defineNuxtConfig({ app: { head: { title: "App" } } })' },
    { 'index.html': '<html><head><title>My App</title></head></html>' },
  ])('passes when metadata is present', async (files) => {
    expect((await run(metadataConfiguredRule, files)).passed).toBe(true);
  });

  it('accepts site.name with a Nuxt SEO module, but not site.name alone', async () => {
    const seo = "export default defineNuxtConfig({ modules: ['@nuxt/ui', '@nuxtseo/module'], site: { url: 'https://q.example', name: 'Quizzler' } })";
    expect((await run(metadataConfiguredRule, { 'nuxt.config.ts': seo, 'app.vue': sfc('<div />') })).passed).toBe(true);
    const plain = "export default defineNuxtConfig({ modules: ['@nuxt/ui'], site: { name: 'Quizzler' } })";
    expect((await run(metadataConfiguredRule, { 'nuxt.config.ts': plain, 'app.vue': sfc('<div />') })).passed).toBe(false);
    const empty = "export default defineNuxtConfig({ modules: ['@nuxtjs/seo'], site: {}, runtimeConfig: { public: { name: 'internal' } } })";
    expect((await run(metadataConfiguredRule, { 'nuxt.config.ts': empty, 'app.vue': sfc('<div />') })).passed).toBe(false);
  });

  it('fails when no metadata is configured', async () => {
    expect((await run(metadataConfiguredRule, { 'app.vue': sfc('<div />'), 'index.html': '<html><head><title></title></head></html>' })).passed).toBe(false);
  });

  it('is n/a for a Tauri app (the window title lives in tauri.conf.json), not for Electron', async () => {
    const pkg = (dep: string) => JSON.stringify({ dependencies: { nuxt: '^4.0.0', [dep]: '^2.0.0' } });
    expect((await run(metadataConfiguredRule, { 'package.json': pkg('@tauri-apps/plugin-os'), 'app.vue': sfc('<div />') })).notApplicable).toBe(true);
    expect((await run(metadataConfiguredRule, { 'package.json': pkg('electron'), 'app.vue': sfc('<div />') })).passed).toBe(false);
  });
});

describe('FOUNDATION_007 color mode toggle (suggestion)', () => {
  it('is n/a when colorMode is disabled in config', async () => {
    expect((await run(colorModeConfiguredRule, { 'nuxt.config.ts': 'export default defineNuxtConfig({ ui: { colorMode: false } })' })).notApplicable).toBe(true);
  });

  it('passes with UColorModeButton or useColorMode()', async () => {
    expect((await run(colorModeConfiguredRule, { 'app.vue': sfc('<UColorModeButton />') })).passed).toBe(true);
    expect((await run(colorModeConfiguredRule, { 'app.vue': sfc('<div />', 'const mode = useColorMode()') })).passed).toBe(true);
  });

  it('suggests when missing', async () => {
    const r = await run(colorModeConfiguredRule, { 'app.vue': sfc('<div />') });
    expect(r.passed).toBe(false);
  });
});

describe('Inertia and multi-page shells', () => {
  const inertiaPkg = JSON.stringify({ dependencies: { vue: '^3.5.0', '@nuxt/ui': '^4.0.0', '@inertiajs/vue3': '^2.0.0' } });

  it('does not ask an Inertia app for a client-side 404 route', async () => {
    const r = await run(notFoundPageRule, { 'package.json': inertiaPkg, 'resources/js/pages/Home.vue': sfc('<div />') }, 'vue-spa');
    expect(r.notApplicable).toBe(true);
  });

  it('accepts Inertia <Head>, createInertiaApp title and Blade <title>', async () => {
    const base = { 'package.json': inertiaPkg };
    expect((await run(metadataConfiguredRule, { ...base, 'resources/js/pages/Home.vue': sfc('<Head title="Home" /><div />') }, 'vue-spa')).passed).toBe(true);
    expect((await run(metadataConfiguredRule, { ...base, 'resources/js/app.ts': "createInertiaApp({ title: (t) => `${t} - App`, resolve })" }, 'vue-spa')).passed).toBe(true);
    expect((await run(metadataConfiguredRule, { ...base, 'resources/views/app.blade.php': '<title inertia>{{ config("app.name") }}</title>' }, 'vue-spa')).passed).toBe(true);
  });

  it('needs an actual Inertia title, not any <Head> or title: key', async () => {
    const base = { 'package.json': inertiaPkg };
    expect((await run(metadataConfiguredRule, { ...base, 'resources/js/pages/Home.vue': sfc('<Head><meta name="description" content="x" /></Head>') }, 'vue-spa')).passed).toBe(false);
    expect((await run(metadataConfiguredRule, { ...base, 'resources/js/pages/Home.vue': sfc('<Head><title>Home</title></Head>') }, 'vue-spa')).passed).toBe(true);
    const toast = "createInertiaApp({ resolve, setup() { toast({ title: 'Hi' }) } })";
    expect((await run(metadataConfiguredRule, { ...base, 'resources/js/app.ts': toast }, 'vue-spa')).passed).toBe(false);
  });

  it('reads title and favicon from Vite page entries and Blade layouts', async () => {
    expect((await run(metadataConfiguredRule, { 'src/ui/popup/index.html': '<html><head><title>Popup</title></head></html>' }, 'vue-spa')).passed).toBe(true);
    expect((await run(faviconPresentRule, { 'src/ui/popup/index.html': '<link rel="icon" href="/icon.png">' }, 'vue-spa')).passed).toBe(true);
    expect((await run(faviconPresentRule, { 'resources/views/app.blade.php': '<link rel="icon" href="/favicon.svg">' }, 'vue-spa')).passed).toBe(true);
  });

  it('still requires 404 handling in a plain Vue SPA', async () => {
    const r = await run(notFoundPageRule, { 'package.json': JSON.stringify({ dependencies: { vue: '^3.5.0' } }), 'src/App.vue': sfc('<RouterView />') }, 'vue-spa');
    expect(r.passed).toBe(false);
  });
});

describe('FOUNDATION_008 Nuxt UI CSS import', () => {
  const pkg = JSON.stringify({ dependencies: { '@nuxt/ui': '^4.1.0' } });

  it('is n/a without @nuxt/ui, for v2, or when no CSS files exist', async () => {
    expect((await run(nuxtUiCssImportRule, { 'app.css': '' })).notApplicable).toBe(true);
    expect((await run(nuxtUiCssImportRule, { 'package.json': JSON.stringify({ dependencies: { '@nuxt/ui': '^2.20.0' } }), 'assets/css/main.css': '' })).notApplicable).toBe(true);
    expect((await run(nuxtUiCssImportRule, { 'package.json': pkg, 'app.vue': sfc('<div />') })).notApplicable).toBe(true);
  });

  it('passes when @import "@nuxt/ui" is present and fails when missing', async () => {
    expect((await run(nuxtUiCssImportRule, { 'package.json': pkg, 'app/assets/css/main.css': '@import "tailwindcss";\n@import "@nuxt/ui";\n' })).passed).toBe(true);
    const r = await run(nuxtUiCssImportRule, { 'package.json': pkg, 'src/assets/main.css': '@import "tailwindcss";\n' });
    expect(r.passed).toBe(false);
    expect(r.violations[0].filePath).toContain('main.css');
  });
});
