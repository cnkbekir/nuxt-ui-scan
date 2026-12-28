/**
 * The false positives left over from the earlier validation rounds. Every exemption comes with the case it must not
 * hide.
 */
import { describe, expect, it } from 'vitest';
import type { Rule } from '../src/types/rule.js';
import { focusVisiblePresentRule } from '../src/rules/a11y/focus-visible-present.js';
import { formFieldLabelingRule } from '../src/rules/a11y/form-field-labeling.js';
import { imageAltPresentRule } from '../src/rules/a11y/image-alt-present.js';
import { keyboardNavAvailableRule } from '../src/rules/a11y/keyboard-nav-available.js';
import { skipLinkPresentRule } from '../src/rules/a11y/skip-link-present.js';
import { placeholderNotLabelRule } from '../src/rules/forms/placeholder-not-label.js';
import { requiredFieldsMarkedRule } from '../src/rules/forms/required-fields-marked.js';
import { breadcrumbNavPresentRule } from '../src/rules/interaction/breadcrumb-nav-present.js';
import { mobileNavPresentRule } from '../src/rules/interaction/mobile-nav-present.js';
import { modalConfirmationRule } from '../src/rules/interaction/modal-confirmation.js';
import { toastFeedbackPresentRule } from '../src/rules/interaction/toast-feedback-present.js';
import { noHardcodedUrlsRule } from '../src/rules/production/no-hardcoded-urls.js';
import { noInlineStylesRule } from '../src/rules/production/no-inline-styles.js';
import { emptyStatePresentRule } from '../src/rules/states/empty-state-present.js';
import { errorStateHandledRule } from '../src/rules/states/error-state-handled.js';
import { pendingUiFeedbackRule } from '../src/rules/states/pending-ui-feedback.js';
import { skeletonOnFetchRule } from '../src/rules/states/skeleton-on-fetch.js';
import { successFeedbackPresentRule } from '../src/rules/states/success-feedback-present.js';
import { listFilesSync } from '../src/core/parser.js';
import { run, sfc } from './helpers.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Number of findings of a rule for one component. */
const count = async (rule: Rule, template: string, script = '', files: Record<string, string> = {}) =>
  (await run(rule, { 'components/Item.vue': sfc(template, script), ...files })).violations.length;

describe('FOUNDATION_004 shell templates of a Python backend', () => {
  it('reads templates/*.html and app/templates/*.html', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nuxt-ui-scan-'));
    try {
      for (const file of ['app/templates/index.html', 'templates/base.html', 'docs/templates/index.html']) {
        fs.mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
        fs.writeFileSync(path.join(root, file), '<link rel="icon" href="/static/favicon.svg">');
      }
      expect(listFilesSync(root)).toEqual(['app/templates/index.html', 'templates/base.html']);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('A11Y_002 images that are never displayed', () => {
  it('leaves out a source image for a canvas', async () => {
    expect(await count(imageAltPresentRule, '<img ref="source" :src="src" class="hidden">')).toBe(0);
    expect(await count(imageAltPresentRule, `<img ref="source" :src="src" :class="cn('hidden size-8', $props.class)">`)).toBe(0);
  });

  it('still reports an image that is shown at times', async () => {
    expect(await count(imageAltPresentRule, '<img :src="src" class="hidden md:block">')).toBe(1);
    expect(await count(imageAltPresentRule, '<img :src="src" :class="{ hidden: !open }">')).toBe(1);
    expect(await count(imageAltPresentRule, '<img :src="src" class="overflow-hidden">')).toBe(1);
  });
});

describe('A11Y_003 / FORMS_006 field components labeled where they are used', () => {
  const field = (attrs: string) => sfc(`<USelect v-model="model" ${attrs} />`, 'const model = defineModel<string>()');
  const findings = async (rule: Rule, attrs: string, files: Record<string, string>) =>
    (await run(rule, { 'components/PeriodSelect.vue': field(attrs), ...files })).violations.length;
  const labeled = '<UFormField label="Period"><PeriodSelect v-model="a" /></UFormField>';

  it('looks for the label at every use', async () => {
    const files = { 'pages/index.vue': sfc(`<div>${labeled}<label for="p">Period</label><PeriodSelect id="p" v-model="b" /></div>`) };
    expect(await findings(formFieldLabelingRule, ':items="items"', files)).toBe(0);
    expect(await findings(placeholderNotLabelRule, 'placeholder="Default"', files)).toBe(0);
  });

  it('still reports it when one use has no label', async () => {
    const files = { 'pages/index.vue': sfc(`<div>${labeled}<PeriodSelect v-model="b" /></div>`) };
    expect(await findings(formFieldLabelingRule, ':items="items"', files)).toBe(1);
    expect(await findings(placeholderNotLabelRule, 'placeholder="Default"', files)).toBe(1);
  });

  it('trusts a registry that renders it through <component :is>', async () => {
    const registry = { 'utils/widgets.ts': "import PeriodSelect from '../components/PeriodSelect.vue'\nexport const widgets = { period: PeriodSelect }" };
    expect(await findings(formFieldLabelingRule, ':items="items"', registry)).toBe(0);
    expect(await findings(placeholderNotLabelRule, `:placeholder="placeholder || 'Select'"`, registry)).toBe(0);
    // A control that says itself what it asks for has to be named there too.
    expect(await findings(placeholderNotLabelRule, 'placeholder="What is happening?"', registry)).toBe(1);
  });

  it('still reports an app component that nothing renders, and a control with other markup around it', async () => {
    expect(await findings(formFieldLabelingRule, ':items="items"', {})).toBe(1);
    const wrapped = { 'components/Box.vue': sfc('<div><UInput v-model="model" /></div>', 'const model = defineModel()'), 'pages/index.vue': sfc('<UFormField label="Name"><Box /></UFormField>') };
    expect((await run(formFieldLabelingRule, wrapped)).violations).toHaveLength(1);
  });

  it('still reports a component that keeps its attributes to itself', async () => {
    const files = {
      'components/PeriodSelect.vue': sfc('<USelect v-model="model" />', 'defineOptions({ inheritAttrs: false })\nconst model = defineModel()'),
      'pages/index.vue': sfc('<PeriodSelect aria-label="Period" />'),
    };
    expect((await run(formFieldLabelingRule, files)).violations).toHaveLength(1);
  });
});

describe('A11Y_005 single-page apps', () => {
  const page = sfc('<div><header><UButton to="/a" label="A" /></header><main>Hi</main></div>');
  const applies = async (files: Record<string, string>) => !(await run(skipLinkPresentRule, files)).notApplicable;

  it('has no block that repeats from page to page', async () => {
    expect(await applies({ 'app/app.vue': sfc('<UApp><NuxtPage /></UApp>'), 'app/pages/index.vue': page })).toBe(false);
  });

  it('still applies with a second page, a dynamic page or a header in the shell', async () => {
    const shell = { 'app/app.vue': sfc('<UApp><NuxtPage /></UApp>') };
    expect(await applies({ ...shell, 'app/pages/index.vue': page, 'app/pages/about.vue': page })).toBe(true);
    expect(await applies({ ...shell, 'app/pages/[...slug].vue': page })).toBe(true);
    expect(await applies({ 'app/app.vue': sfc('<UApp><UHeader /><NuxtPage /></UApp>'), 'app/pages/index.vue': sfc('<p>Hi</p>') })).toBe(true);
  });
});

describe('A11Y_006 class on the wrapper of a Nuxt UI field', () => {
  it('leaves the focus ring of the control alone', async () => {
    expect(await count(focusVisiblePresentRule, '<UInput v-model="q" class="border-0 outline-none" />')).toBe(0);
  });

  it('still reports the control itself', async () => {
    expect(await count(focusVisiblePresentRule, `<UInput v-model="q" :ui="{ base: 'outline-none ring-0' }" />`)).toBe(1);
    expect(await count(focusVisiblePresentRule, '<USelect v-model="q" class="outline-none" />')).toBe(1);
    expect(await count(focusVisiblePresentRule, '<input v-model="q" class="outline-none">')).toBe(1);
  });

  it('accepts the toast region imported from reka-ui', async () => {
    const template = '<ToastViewport class="fixed top-4 outline-none" />';
    expect(await count(focusVisiblePresentRule, template, "import { ToastViewport } from 'reka-ui'")).toBe(0);
    expect(await count(focusVisiblePresentRule, template, "import ToastViewport from './ToastViewport.vue'")).toBe(1);
  });
});

describe('A11Y_007 clicks that repeat a control', () => {
  const tabs = '<button v-for="t in tabs" :key="t.id" @click="focus = t.id">{{ t.label }}</button>';
  it('accepts a panel that sets the state of a button list', async () => {
    expect(await count(keyboardNavAvailableRule, `<div>${tabs}<div @click="focus = 'admin'">Admin</div></div>`)).toBe(0);
  });

  it('still reports one that sets another state, or whose buttons cannot be reached', async () => {
    expect(await count(keyboardNavAvailableRule, `<div>${tabs}<div @click="selected = 'admin'">Admin</div></div>`)).toBe(1);
    const unreachable = tabs.replace('<button', '<button tabindex="-1"');
    expect(await count(keyboardNavAvailableRule, `<div>${unreachable}<div @click="focus = 'admin'">Admin</div></div>`)).toBe(1);
  });

  const row = (handler: string) => `<li><div @click="${handler}">{{ item.name }}</div><UDropdownMenu :items="menu(item)"><UButton label="More" /></UDropdownMenu></li>`;
  const menu = (call: string) => `const menu = (item) => [{ label: 'View', onSelect: () => ${call} }]`;
  it('accepts a row whose menu offers the same action', async () => {
    expect(await count(keyboardNavAvailableRule, row('view(item)'), menu('view(item)'))).toBe(0);
  });

  it('still reports a row whose menu does something else', async () => {
    expect(await count(keyboardNavAvailableRule, row('view(item)'), menu('remove(item)'))).toBe(1);
    expect(await count(keyboardNavAvailableRule, row('view(item)'), menu("view(item, 'fix')"))).toBe(1);
    expect(await count(keyboardNavAvailableRule, '<li><div @click="view(item)">{{ item.name }}</div></li>', menu('view(item)'))).toBe(1);
  });
});

describe('FORMS_004 forms that say what is optional, or need nothing', () => {
  const form = (fields: string) => `<UForm :schema="schema" :state="state">${fields}</UForm>`;
  const title = '<UFormField label="Title" name="title"><UInput v-model="state.title" /></UFormField>';
  const script = (shape: string, state = "title: ''") => `import { z } from 'zod'\nconst schema = z.object({ ${shape} })\nconst state = reactive({ ${state} })`;

  it('accepts optional fields that say so and asterisks written by hand', async () => {
    expect(await count(requiredFieldsMarkedRule, form('<UFormField label="Comment (optional)" name="c"><UTextarea /></UFormField>'))).toBe(0);
    expect(await count(requiredFieldsMarkedRule, form('<UFormField name="url"><template #label>URL <span class="text-error">*</span></template><UInput /></UFormField>'))).toBe(0);
    expect(await count(requiredFieldsMarkedRule, form('<UFormField label="Name *" name="n"><UInput /></UFormField>'))).toBe(0);
  });

  it('accepts a schema that lets every field stay empty', async () => {
    expect(await count(requiredFieldsMarkedRule, form(title), script('title: z.string().max(50), on: z.boolean(), n: z.number().min(1).optional()'))).toBe(0);
  });

  it('still reports a form with a required field', async () => {
    expect(await count(requiredFieldsMarkedRule, form(title), script('title: z.string().min(1)'))).toBe(1);
    expect(await count(requiredFieldsMarkedRule, form(title), script('title: z.string().max(50), email: z.string().email()'))).toBe(1);
    // z.string() rejects undefined, which is what an untouched field holds here.
    expect(await count(requiredFieldsMarkedRule, form(title), script('title: z.string()', 'title: undefined'))).toBe(1);
    const mixed = `${title}<UFormField label="Comment (optional)" name="c"><UTextarea /></UFormField>`;
    expect(await count(requiredFieldsMarkedRule, form(mixed))).toBe(1);
  });
});

describe('INTERACTION_002 feedback without a toast', () => {
  const form = (region: string) => `<div><UForm :state="s" @submit="save"><UButton type="submit" label="Save" /></UForm>${region}</div>`;
  const passes = async (files: Record<string, string>) => (await run(toastFeedbackPresentRule, files)).passed;

  it('accepts a live region that announces the outcome', async () => {
    expect(await passes({ 'app.vue': sfc(form('<p role="status">{{ message }}</p>')) })).toBe(true);
    expect(await passes({ 'app.vue': sfc(form('<p aria-live="polite">{{ message }}</p>')) })).toBe(true);
  });

  it('still suggests feedback when the region only says that something loads', async () => {
    expect(await passes({ 'app.vue': sfc(form('<p role="status">Loading…</p>')) })).toBe(false);
    expect(await passes({ 'app.vue': sfc(form('<p v-if="loading" role="status">{{ text }}</p>')) })).toBe(false);
  });

  it('does not take a build script for an action of the app', async () => {
    const post = "await fetch('https://api.acme.dev/x', { method: 'POST' })";
    expect((await run(toastFeedbackPresentRule, { 'app.vue': sfc('<p>Hi</p>'), 'scripts/publish.ts': post })).notApplicable).toBe(true);
    expect(await passes({ 'app.vue': sfc('<p>Hi</p>'), 'composables/usePublish.ts': post })).toBe(false);
  });
});

describe('INTERACTION_003 navigation that is not a site menu, or wraps', () => {
  const links = Array.from({ length: 5 }, (_, i) => `<NuxtLink to="/${i}">Page ${i}</NuxtLink>`).join('');
  const reported = async (nav: string) => (await run(mobileNavPresentRule, { 'app.vue': sfc(`<header>${nav}</header>`) })).violations.length;

  it('accepts links that wrap, panel tabs, breadcrumbs and a table of contents', async () => {
    expect(await reported(`<nav class="flex flex-wrap gap-2">${links}</nav>`)).toBe(0);
    expect(await reported(`<nav class="tabs" aria-label="Inspector views">${links}</nav>`)).toBe(0);
    expect(await reported(`<nav aria-label="Breadcrumb">${links}</nav>`)).toBe(0);
    expect(await reported(`<nav aria-label="On this page">${links}</nav>`)).toBe(0);
  });

  it('accepts a drawing of a menu', async () => {
    const drawn = '<button>Home</button><button>Docs</button><button>Blog</button><button>About</button>';
    expect(await reported(`<nav>${drawn}</nav>`)).toBe(0);
    expect(await reported(`<nav>${drawn.replace('<button>', '<button @click="go">')}</nav>`)).toBe(1);
  });

  it('still reports a menu that wraps only where it is shown', async () => {
    expect(await reported(`<nav class="flex gap-2">${links}</nav>`)).toBe(1);
    expect(await reported(`<nav class="hidden flex-wrap md:flex">${links}</nav>`)).toBe(1);
    expect(await reported(`<nav aria-label="Main">${links}</nav>`)).toBe(1);
  });
});

describe('INTERACTION_004 depth of a page', () => {
  const page = sfc('<h1>Hi</h1>');
  const reported = async (files: Record<string, string>) => (await run(breadcrumbNavPresentRule, files)).violations.length;

  it('counts [owner]/[repo] as one level and skips a page that draws nothing', async () => {
    expect(await reported({ 'pages/repo/[owner]/[repo].vue': page })).toBe(0);
    expect(await reported({ 'pages/cli/project/[name].vue': sfc('<div><!-- drawn by cli.vue --></div>') })).toBe(0);
  });

  it('still reports a parameter below a page of its own, and a page with content', async () => {
    expect(await reported({ 'pages/repo/[owner]/[repo].vue': page, 'pages/repo/[owner]/index.vue': page })).toBe(1);
    expect(await reported({ 'pages/cli/project/[name].vue': page })).toBe(1);
    expect(await reported({ 'pages/cli/project/[name].vue': sfc('<div ref="terminal" />') })).toBe(1);
  });
});

describe('INTERACTION_005 lists and caches', () => {
  const button = (handler: string) => `<div><UButton label="Remove" @click="${handler}" /></div>`;
  const other = { 'components/Edit.vue': sfc('<UModal title="Edit" />') };

  it('needs no confirmation to leave a list or drop a cached copy', async () => {
    for (const handler of ['removeFromFavorites(id)', 'store.removeFromCart(item)', 'removeFromWishlist(id)', 'store.$cache.removeLayer(layer.id)', 'queryCache.remove(key)']) {
      expect(await count(modalConfirmationRule, button(handler), '', other), handler).toBe(0);
    }
  });

  it('still asks for one when people or records lose something', async () => {
    for (const handler of ['removeFromTeam(user)', 'removeFromProject(id)', 'deleteItem(id)', 'removeCacheServer(id)']) {
      expect(await count(modalConfirmationRule, button(handler), '', other), handler).toBe(1);
    }
  });
});

describe('PRODUCTION_002 defaults for development', () => {
  const client = (name: string, url: string, spread: string) => `const ${name} = { baseURL: '${url}' }\nexport const create = (options) => new Client(${spread})`;
  const reported = async (source: string) => (await run(noHardcodedUrlsRule, { 'lib/api.ts': source })).violations.length;

  it('accepts a localhost default the caller overrides, and ungh.cc', async () => {
    expect(await reported(client('clientDefaults', 'http://localhost:8000', '{ ...clientDefaults, ...options }'))).toBe(0);
    expect(await reported("export const stars = (repo) => $fetch(`https://ungh.cc/repos/${repo}`)")).toBe(0);
  });

  it('still reports one that nothing can override, or that names a real host', async () => {
    expect(await reported(client('clientDefaults', 'http://localhost:8000', 'clientDefaults'))).toBe(1);
    expect(await reported(client('clientDefaults', 'http://localhost:8000', '{ ...options, ...clientDefaults }'))).toBe(1);
    expect(await reported(client('clientDefaults', 'https://api.acme.dev', '{ ...clientDefaults, ...options }'))).toBe(1);
    expect(await reported(client('config', 'http://localhost:8000', '{ ...config, ...options }'))).toBe(1);
  });
});

describe('PRODUCTION_005 drawn backgrounds and virtual rows', () => {
  const dots = (color: string, more = '') => `<div style="background-image: radial-gradient(${color} 1px, transparent 1px); background-size: 24px 24px;${more}" />`;

  it('accepts a dot grid in a theme color', async () => {
    expect(await count(noInlineStylesRule, dots('var(--ui-border)'))).toBe(0);
    expect(await count(noInlineStylesRule, dots('currentColor'))).toBe(0);
  });

  it('still reports a fixed color, another property and a size without a gradient', async () => {
    expect(await count(noInlineStylesRule, dots('#ccc'))).toBe(1);
    expect(await count(noInlineStylesRule, dots('currentColor', ' width: 24px;'))).toBe(1);
    expect(await count(noInlineStylesRule, '<div style="background-size: 24px 24px" />')).toBe(1);
  });

  it('accepts the row height a virtual list calculates with, and no other', async () => {
    const script = 'const { list } = useVirtualList(items, { itemHeight: 40 })';
    expect(await count(noInlineStylesRule, '<div style="height: 40px" />', script)).toBe(0);
    expect(await count(noInlineStylesRule, '<div style="height: 48px" />', script)).toBe(1);
    expect(await count(noInlineStylesRule, '<div style="height: 40px" />')).toBe(1);
  });
});

describe('STATES_001 requests somebody else starts, optional extras', () => {
  const composable = (options: string) => ({ 'composables/useJobs.ts': `export function useJobs() {\n  const { data, execute } = useFetch('/api/jobs', { ${options} })\n  const jobs = computed(() => data.value ?? [])\n  return { jobs, execute }\n}` });
  const reported = async (files: Record<string, string>) => (await run(skeletonOnFetchRule, files)).violations.length;

  it('leaves immediate: false in a composable to its caller', async () => {
    expect(await reported(composable('immediate: false'))).toBe(0);
    expect(await reported(composable('lazy: true'))).toBe(1);
  });

  it('still reports immediate: false in a component', async () => {
    const script = "const { data, execute } = useLazyFetch('/api/jobs', { immediate: false })";
    expect(await count(skeletonOnFetchRule, '<p>{{ data }}</p>', script)).toBe(1);
  });

  const script = "const { data: commit } = useLazyFetch('/api/commit', { server: false })";
  it('accepts a browser-only extra that draws nothing without its data', async () => {
    expect(await count(skeletonOnFetchRule, '<p v-if="commit">{{ commit.date }}</p>', script)).toBe(0);
  });

  it('still reports it in a page, next to other content or with a fallback', async () => {
    expect(await reported({ 'pages/index.vue': sfc('<p v-if="commit">{{ commit.date }}</p>', script) })).toBe(1);
    expect(await count(skeletonOnFetchRule, '<div><h2>Last commit</h2><p v-if="commit">{{ commit.date }}</p></div>', script)).toBe(1);
    expect(await count(skeletonOnFetchRule, '<p v-if="commit">{{ commit.date }}</p><p v-else>No commit</p>', script)).toBe(1);
    expect(await count(skeletonOnFetchRule, '<p v-if="commit">{{ commit.date }}</p>', script.replace(', { server: false }', ''))).toBe(1);
  });
});

describe('STATES_002 content queries built in steps', () => {
  const list = (body: string, before = '') => ({ 'composables/useList.ts': `${before}\nexport function useList() {\n  const { data } = useAsyncData('list', () => {\n${body}\n  })\n  const items = computed(() => data.value ?? [])\n  return { items }\n}` });
  const reported = async (files: Record<string, string>) => (await run(errorStateHandledRule, files)).violations.length;

  it('knows a query kept in a variable or built by a helper', async () => {
    expect(await reported(list("let query = queryCollection('page')\nif (limit) query = query.limit(limit)\nreturn query.all()"))).toBe(0);
    expect(await reported(list('return build().all()', "const build = () => { let query = queryCollection('page'); return query }"))).toBe(0);
  });

  it('still reports a request that can fail', async () => {
    expect(await reported(list("let query = api.collection('page')\nreturn query.all()"))).toBe(1);
    expect(await reported(list("const query = queryCollection('page')\nreturn $fetch('/api/x')"))).toBe(1);
  });
});

describe('STATES_003 lists that always have an entry', () => {
  const list = (source: string) => `<div v-for="row in ${source}" :key="row.id">{{ row.name }}</div>`;

  it('knows the first entries of a fixed list and lists of a given length', async () => {
    expect(await count(emptyStatePresentRule, list('shown'), "const all = [{ id: 1 }, { id: 2 }]\nconst shown = computed(() => all.slice(0, 3))")).toBe(0);
    expect(await count(emptyStatePresentRule, list('dots'), 'const dots = ref(Array.from({ length: 12 }, create))')).toBe(0);
    expect(await count(emptyStatePresentRule, list('router.getRoutes()'), 'const router = useRouter()')).toBe(0);
  });

  it('still reports the rest of a list and a list of unknown length', async () => {
    expect(await count(emptyStatePresentRule, list('rest'), 'const all = [{ id: 1 }, { id: 2 }]\nconst rest = computed(() => all.slice(from.value))')).toBe(1);
    expect(await count(emptyStatePresentRule, list('dots'), 'const dots = ref(Array.from({ length: total }, create))')).toBe(1);
  });

  const fields = (body: string) => `const props = defineProps<{ schema: any }>()\nconst fields = computed(() => {\n${body}\n})`;
  it('leaves a list built entry for entry from props to the parent', async () => {
    const body = 'const shape = props.schema.shape\nreturn Object.entries(shape).map(([id, v]) => ({ id, check: v.checks.find((c) => c.on) }))';
    expect(await count(emptyStatePresentRule, list('fields'), fields(body))).toBe(0);
  });

  it('still reports one that drops entries or reads other state', async () => {
    expect(await count(emptyStatePresentRule, list('fields'), fields('const rows = props.schema.rows.filter((r) => r.on)\nreturn rows.map((r) => r)'))).toBe(1);
    expect(await count(emptyStatePresentRule, list('fields'), `const found = ref([])\n${fields('const n = props.schema.n\nreturn found.value.map((r) => ({ ...r, n }))')}`)).toBe(1);
  });

  it('accepts rows whose last one cannot be removed', async () => {
    const rows = (attrs: string) => `<div v-for="(row, i) in rows" :key="i"><UInput v-model="row.name" /><UButton label="Remove" ${attrs} @click="removeRow(i)" /></div>`;
    const script = 'const rows = ref([{ name: "" }])\nconst removeRow = (i) => rows.value.splice(i, 1)';
    expect(await count(emptyStatePresentRule, rows(':disabled="rows.length === 1"'), script)).toBe(0);
    expect(await count(emptyStatePresentRule, rows('v-if="rows.length > 1"'), script)).toBe(0);
    expect(await count(emptyStatePresentRule, rows(':disabled="saving"'), script)).toBe(1);
    expect(await count(emptyStatePresentRule, rows(':disabled="rows.length === 0"'), script)).toBe(1);
  });

  it('accepts a list with a row that is always there', async () => {
    const script = "const { data: items } = await useFetch('/api/items')";
    const item = '<li v-for="i in items" :key="i.id">{{ i.name }}</li>';
    expect(await count(emptyStatePresentRule, `<ul>${item}<li><button>Sign out</button></li></ul>`, script)).toBe(0);
    expect(await count(emptyStatePresentRule, `<ul>${item}</ul>`, script)).toBe(1);
    expect(await count(emptyStatePresentRule, `<div><div v-for="i in items" :key="i.id">{{ i.name }}</div><div>Footer</div></div>`, script)).toBe(1);
  });
});

describe('STATES_004 clicks that change the screen first', () => {
  const step = (first: string) => `const step = ref('welcome')\nasync function create() {\n  ${first}\n  await $fetch('/api/setup', { method: 'POST' })\n  step.value = 'done'\n}`;
  const wizard = '<div v-if="step === \'welcome\'"><UButton label="Create" @click="create" /></div>';

  it('accepts a button that is gone before the request starts', async () => {
    expect(await count(pendingUiFeedbackRule, wizard, step("step.value = 'creating'"))).toBe(0);
  });

  it('still reports one that stays until the request is done', async () => {
    expect(await count(pendingUiFeedbackRule, wizard, step(''))).toBe(1);
    expect(await count(pendingUiFeedbackRule, wizard, step("step.value = 'welcome'"))).toBe(1);
    expect(await count(pendingUiFeedbackRule, wizard.replace(/ v-if="[^"]*"/, ''), step("step.value = 'creating'"))).toBe(1);
  });

  const modal = '<div><UButton label="Record" @click="record" /><UModal v-model:open="open" title="Record" /></div>';
  it('accepts a click that opens a modal over the button', async () => {
    expect(await count(pendingUiFeedbackRule, modal, 'const open = ref(false)\nasync function record() { open.value = true; await start() }')).toBe(0);
  });

  it('still reports a modal that opens after the wait, or closes', async () => {
    expect(await count(pendingUiFeedbackRule, modal, 'const open = ref(false)\nasync function record() { await start(); open.value = true }')).toBe(1);
    expect(await count(pendingUiFeedbackRule, modal, 'const open = ref(false)\nasync function record() { open.value = false; await start() }')).toBe(1);
  });
});

describe('STATES_005 forms that show the answer', () => {
  const form = (after: string) => `<div><UForm :state="state" @submit="check"><UInput v-model="state.code" /></UForm>${after}</div>`;
  const script = "const state = reactive({ code: '' })\nconst balance = ref()\nasync function check() { balance.value = await $fetch('/api/balance') }";

  it('accepts an answer the template prints', async () => {
    expect(await count(successFeedbackPresentRule, form('<p v-if="balance">{{ balance }}</p>'), script)).toBe(0);
  });

  it('still reports an answer nobody sees, and one that is only an error', async () => {
    expect(await count(successFeedbackPresentRule, form(''), script)).toBe(1);
    const error = script.replaceAll('balance.value', 'errors.value').replace('const balance', 'const errors');
    expect(await count(successFeedbackPresentRule, form('<p v-if="errors">{{ errors }}</p>'), error)).toBe(1);
  });

  it('leaves an Inertia submit to the page the server answers with', async () => {
    const inertia = (from: string) => `import { useForm } from '${from}'\nconst form = useForm({ code: '' })\nconst check = () => form.post('/confirm')`;
    expect(await count(successFeedbackPresentRule, form(''), inertia('@inertiajs/vue3'))).toBe(0);
    expect(await count(successFeedbackPresentRule, form(''), inertia('vee-validate'))).toBe(1);
  });
});

describe('hostile or unusual input', () => {
  /** Milliseconds a rule needs for one component. The patterns once took minutes for these. */
  const time = async (rule: Rule, template: string, script = '') => {
    const start = performance.now();
    await count(rule, template, script);
    return performance.now() - start;
  };
  const gap = ' '.repeat(5000);

  it('reads long click handlers and unfinished imports in linear time', async () => {
    expect(await time(keyboardNavAvailableRule, `<div><div @click="a =${gap};x" /><button @click="a = b${gap};x">A</button></div>`)).toBeLessThan(500);
    const text = `const text = \`${'import { useForm '.repeat(3000)}\``;
    expect(await time(successFeedbackPresentRule, '<UForm :state="s" @submit="save" />', text)).toBeLessThan(500);
  });

  it('takes any file name for a component name', async () => {
    const field = sfc('<USelect v-model="model" />', 'const model = defineModel()');
    for (const name of ['Field (', 'Field+*', '[id]', 'Field)|(']) {
      const files = { [`components/${name}.vue`]: field, 'utils/list.ts': 'export const id = 1' };
      expect((await run(formFieldLabelingRule, files)).violations, name).toHaveLength(1);
    }
  });
});
