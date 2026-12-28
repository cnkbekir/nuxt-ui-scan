/**
 * Findings from the sixth validation round (42 packages never scanned before). Every exemption comes with the
 * case it must not hide.
 */
import { describe, expect, it } from 'vitest';
import type { Rule } from '../src/types/rule.js';
import { buttonAriaLabelRule } from '../src/rules/a11y/button-aria-label.js';
import { focusVisiblePresentRule } from '../src/rules/a11y/focus-visible-present.js';
import { overlayAccessibleTitleRule } from '../src/rules/a11y/overlay-accessible-title.js';
import { skipLinkPresentRule } from '../src/rules/a11y/skip-link-present.js';
import { inputTypesPresentRule } from '../src/rules/forms/input-types-present.js';
import { submitButtonPresentRule } from '../src/rules/forms/submit-button-present.js';
import { colorModeConfiguredRule } from '../src/rules/foundation/color-mode-configured.js';
import { breadcrumbNavPresentRule } from '../src/rules/interaction/breadcrumb-nav-present.js';
import { commandPaletteShortcutRule } from '../src/rules/interaction/command-palette-shortcut.js';
import { mobileNavPresentRule } from '../src/rules/interaction/mobile-nav-present.js';
import { modalConfirmationRule } from '../src/rules/interaction/modal-confirmation.js';
import { overlayVModelOpenRule } from '../src/rules/interaction/overlay-v-model-open.js';
import { noHardcodedUrlsRule } from '../src/rules/production/no-hardcoded-urls.js';
import { nuxtImageUsedRule } from '../src/rules/production/nuxt-image-used.js';
import { responsiveLayoutPresentRule } from '../src/rules/production/responsive-layout-present.js';
import { semanticUiColorRule } from '../src/rules/production/semantic-ui-color.js';
import { emptyStatePresentRule } from '../src/rules/states/empty-state-present.js';
import { pendingUiFeedbackRule } from '../src/rules/states/pending-ui-feedback.js';
import { skeletonOnFetchRule } from '../src/rules/states/skeleton-on-fetch.js';
import { successFeedbackPresentRule } from '../src/rules/states/success-feedback-present.js';
import { listFilesSync } from '../src/core/parser.js';
import { computeFixes } from '../src/core/fixer.js';
import { ctx, run, sfc } from './helpers.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Number of findings of a rule for one component. */
const count = async (rule: Rule, template: string, script = '', files: Record<string, string> = {}) =>
  (await run(rule, { 'components/Item.vue': sfc(template, script), ...files })).violations.length;

describe('Lazy components', () => {
  it('treats LazyUModal, LazyUButton and lazy-u-modal as the component itself', async () => {
    expect(await count(buttonAriaLabelRule, '<LazyUButton icon="i-lucide-x" />')).toBe(1);
    expect(await count(overlayVModelOpenRule, '<LazyUModal v-model="open" title="Edit" />')).toBe(1);
    expect(await count(overlayAccessibleTitleRule, '<lazy-u-modal v-model:open="open"><p>Hi</p></lazy-u-modal>')).toBe(1);
    expect(await count(semanticUiColorRule, '<LazyUAlert color="red" title="Oops" />')).toBe(1);
    expect(await count(buttonAriaLabelRule, '<LazyUButton icon="i-lucide-x" aria-label="Close" />')).toBe(0);
  });

  it('fixes them like the plain component', async () => {
    const edits = await computeFixes(ctx({ 'app.vue': sfc('<UApp><LazyUAlert color="red" title="Oops" /></UApp>') }));
    expect(JSON.stringify(edits)).toContain('error');
  });

  it('leaves the project component LazyUserMenu alone', async () => {
    expect(await count(buttonAriaLabelRule, '<LazyUserButton icon="i-lucide-x" />')).toBe(0);
  });
});

describe('FOUNDATION_007 hand-made theme switches', () => {
  const app = { 'app.vue': sfc('<UApp />') };
  const passes = async (source: string) => (await run(colorModeConfiguredRule, { ...app, 'composables/useTheme.ts': source })).passed;

  it('accepts code that turns dark mode on and off', async () => {
    expect(await passes("document.documentElement.classList.toggle('dark', dark.value)")).toBe(true);
    expect(await passes("on ? el.classList.add('dark') : el.classList.remove('dark')")).toBe(true);
    expect(await passes("document.documentElement.setAttribute('data-theme', theme)")).toBe(true);
    expect(await passes('document.documentElement.dataset.theme = value')).toBe(true);
    expect(await passes('const mode = useNuxtApp().$colorMode')).toBe(true);
  });

  it('still suggests a switch when the code only fixes one theme', async () => {
    expect(await passes("document.documentElement.classList.add('dark')")).toBe(false);
    expect(await passes("document.documentElement.classList.remove('dark')")).toBe(false);
    expect(await passes("document.documentElement.setAttribute('data-theme', 'dark')")).toBe(false);
    expect(await passes("document.documentElement.dataset.theme = 'dark'")).toBe(false);
    expect(await passes("if (document.documentElement.dataset.theme === current) return")).toBe(false);
  });
});

describe('INTERACTION_001 palette inside a popover', () => {
  it('needs no shortcut for a picker in a popover', async () => {
    const picker = '<UPopover><UButton label="Add class" /><template #content><UCommandPalette :groups="groups" /></template></UPopover>';
    expect(await count(commandPaletteShortcutRule, picker)).toBe(0);
    // The app's own palette next to it still does.
    expect(await count(commandPaletteShortcutRule, `<div>${picker}<UModal title="Search"><UCommandPalette :groups="groups" /></UModal></div>`)).toBe(1);
  });
});

describe('INTERACTION_003 navigation that fits small screens', () => {
  const link = (t: string) => `<NuxtLink to="/${t}">${t}</NuxtLink>`;

  it('ignores a visible bar of up to three written-out entries', async () => {
    expect(await count(mobileNavPresentRule, `<nav class="flex gap-4">${link('login')}${link('register')}<ThemeSwitcher /></nav>`)).toBe(0);
  });

  it('still reports longer, generated, hidden or delegated navigation', async () => {
    expect(await count(mobileNavPresentRule, `<nav>${['a', 'b', 'c', 'd'].map(link).join('')}</nav>`)).toBe(1);
    expect(await count(mobileNavPresentRule, '<nav><NuxtLink v-for="l in links" :key="l.to" :to="l.to">{{ l.label }}</NuxtLink></nav>')).toBe(1);
    expect(await count(mobileNavPresentRule, `<nav class="hidden md:flex">${link('docs')}${link('blog')}</nav>`)).toBe(1);
    expect(await count(mobileNavPresentRule, `<nav>${link('home')}<NavLinks /></nav>`)).toBe(1);
    expect(await count(mobileNavPresentRule, '<nav><slot /></nav>')).toBe(1);
    expect(await count(mobileNavPresentRule, '<UNavigationMenu :items="items" />')).toBe(1);
  });

  it('accepts a navigation made for small screens, wherever it lives', async () => {
    const desktop = `<nav>${['a', 'b', 'c', 'd'].map(link).join('')}</nav>`;
    const tabs = '<nav><UButton v-for="t in tabs" :key="t.to" :to="t.to" :label="t.label" /></nav>';
    expect(await count(mobileNavPresentRule, desktop, '', { 'components/MobileNavBar.vue': sfc(tabs) })).toBe(0);
    expect(await count(mobileNavPresentRule, desktop, '', { 'components/Tabs.vue': sfc(`<div v-if="isMobile">${tabs}</div>`) })).toBe(0);
    expect(await count(mobileNavPresentRule, desktop, '', { 'components/Tabs.vue': sfc(`<div v-if="!isMobile">${tabs}</div>`) })).toBe(1);
    expect(await count(mobileNavPresentRule, desktop, '', { 'components/Tabs.vue': sfc(tabs) })).toBe(1);
  });
});

describe('INTERACTION_004 route placeholders', () => {
  it('does not count a nested page with an empty template', async () => {
    const page = 'pages/cli/project/[name]/index.vue';
    expect((await run(breadcrumbNavPresentRule, { [page]: '<template>\n  <!-- rendered by cli.vue -->\n</template>\n' })).notApplicable).toBe(true);
    expect((await run(breadcrumbNavPresentRule, { [page]: sfc('<h1>Project</h1>') })).violations).toHaveLength(1);
  });
});

describe('INTERACTION_005 inline confirmation and draft maps', () => {
  const del = '<button @click="deleteReview">Delete</button>';
  const script = "async function deleteReview() { await $fetch('/api/review', { method: 'DELETE' }) }";

  it('accepts the second step of an inline confirmation', async () => {
    expect(await count(modalConfirmationRule, `<template v-if="confirming === 'delete'">${del}</template>`, script)).toBe(0);
    expect(await count(modalConfirmationRule, `<div><p v-if="a" /><span v-else-if="showConfirm">${del}</span></div>`, script)).toBe(0);
  });

  it('still reports the first step and unrelated conditions', async () => {
    expect(await count(modalConfirmationRule, `<div v-if="!confirming">${del}</div>`, script)).toBe(1);
    expect(await count(modalConfirmationRule, `<div v-if="confirming !== 'delete'">${del}</div>`, script)).toBe(1);
    expect(await count(modalConfirmationRule, `<div v-if="user.emailConfirmed">${del}</div>`, script)).toBe(1);
  });

  it('ignores delete() on a Map or Set created in the component', async () => {
    const row = '<button @click="rules.delete(id)">Remove</button>';
    expect(await count(modalConfirmationRule, row, 'const rules = reactive(new Map<string, Rule>())')).toBe(0);
    expect(await count(modalConfirmationRule, row, 'const rules = ref(new Set())')).toBe(0);
    expect(await count(modalConfirmationRule, row, 'const rules = useRulesApi()')).toBe(1);
    expect(await count(modalConfirmationRule, row, "const rules = reactive(new Map())\nlocalStorage.setItem('rules', '')")).toBe(1);
  });
});

describe('PRODUCTION_002 server routes of a layer', () => {
  it('allows a third-party API there, not in the layer client code', async () => {
    const call = "export default () => $fetch('https://api.acme.dev/repos/nuxt/ui')";
    expect((await run(noHardcodedUrlsRule, { 'layers/core/server/api/repo.get.ts': call })).violations).toHaveLength(0);
    expect((await run(noHardcodedUrlsRule, { 'layers/core/app/composables/useRepo.ts': call })).violations).toHaveLength(1);
    expect((await run(noHardcodedUrlsRule, { 'layers/core/server/api/repo.get.ts': "export default () => $fetch('http://localhost:3001/x')" })).violations).toHaveLength(1);
  });
});

describe('PRODUCTION_003 breakpoints in stylesheets', () => {
  const app = { 'app.vue': sfc('<main class="p-4" />') };
  it('reads width queries from CSS files', async () => {
    expect((await run(responsiveLayoutPresentRule, { ...app, 'assets/main.css': '@media (max-width: 560px) { .tabs { flex-wrap: wrap } }' })).passed).toBe(true);
    expect((await run(responsiveLayoutPresentRule, { ...app, 'assets/main.css': '@media (width >= 40rem) { .a { color: red } }' })).passed).toBe(true);
    expect((await run(responsiveLayoutPresentRule, { ...app, 'assets/main.css': '.grid { @apply grid-cols-1 md:grid-cols-3; }' })).passed).toBe(true);
  });
  it('does not take color scheme, print or theme variables for a responsive layout', async () => {
    for (const css of [
      '@media (prefers-color-scheme: dark) { .a { width: 100% } }',
      '@media print { .a { max-width: none } }',
      '@theme { --breakpoint-md: 48rem; --text-sm: 14px; }',
    ]) expect((await run(responsiveLayoutPresentRule, { ...app, 'assets/main.css': css })).passed, css).toBe(false);
  });
});

describe('PRODUCTION_004 without @nuxt/image', () => {
  const pkg = (deps: object) => ({ 'package.json': JSON.stringify({ dependencies: { nuxt: '^4', '@nuxt/ui': '^4', ...deps } }) });
  const images = (img: string, files: Record<string, string>) => count(nuxtImageUsedRule, img, '', files);

  it('leaves out sources known only at runtime', async () => {
    expect(await images('<img :src="user.avatar" alt="">', pkg({}))).toBe(0);
    expect(await images('<img :src="`https://cdn.example.com/${id}.png`" alt="">', pkg({}))).toBe(0);
  });
  it('keeps the project files', async () => {
    expect(await images('<img src="/hero.png" alt="">', pkg({}))).toBe(1);
    expect(await images('<img :src="`/covers/${slug}.webp`" alt="">', pkg({}))).toBe(1);
    expect(await images(`<img :src="hasPhoto ? '/photo.jpg' : '/placeholder.svg'" alt="">`, pkg({}))).toBe(1);
  });
  it('reports runtime sources once the module is there', async () => {
    expect(await images('<img :src="user.avatar" alt="">', pkg({ '@nuxt/image': '^2' }))).toBe(1);
    expect(await images('<img :src="user.avatar" alt="">', { ...pkg({}), 'nuxt.config.ts': "export default defineNuxtConfig({ modules: ['@nuxt/image'] })" })).toBe(1);
  });
});

describe('STATES_001 awaited together', () => {
  const nav = (last: string) => `export async function useNav() {
  const docs = useAsyncData('docs', () => $fetch('/api/docs'))
  const v3 = useAsyncData('v3', () => $fetch('/api/v3'))
  const label = docs.data
  ${last}
  return { label, old: v3.data }
}`;
  const findings = async (last: string) => (await run(skeletonOnFetchRule, { 'composables/useNav.ts': nav(last) })).violations.length;

  it('counts await Promise.all([a, b]) as blocking for both', async () => {
    expect(await findings('await Promise.all([docs, v3])')).toBe(0);
  });
  it('does not for a request left out of the list, or a conditional await', async () => {
    expect(await findings('await Promise.all([docs])')).toBe(1);
    expect(await findings('if (import.meta.server) await Promise.all([docs, v3])')).toBe(2);
  });
});

describe('STATES_003 lists that cannot be empty, or whose wrapper shows it', () => {
  const li = (source: string) => `<ul><li v-for="i in ${source}" :key="i">{{ i }}</li></ul>`;

  it('knows bundled data files, filtered constants and counts', async () => {
    expect(await count(emptyStatePresentRule, li('items'), "import features from './features.yml'\nconst items = features.items as Item[]")).toBe(0);
    expect(await count(emptyStatePresentRule, li('presets'), "import { PRESETS } from './presets'\nconst presets = PRESETS.filter((p) => p.group === 'calendar')")).toBe(0);
    expect(await count(emptyStatePresentRule, li('Math.min(pageSize, 10)'), 'const pageSize = ref(20)')).toBe(0);
  });

  it('still reports a constant filtered by user input', async () => {
    expect(await count(emptyStatePresentRule, li('hits'), "import { PRESETS } from './presets'\nconst hits = computed(() => PRESETS.filter((p) => p.label.includes(query.value)))")).toBe(1);
  });

  it('leaves a mapped prop list to the parent, but not a filtered or fetched one', async () => {
    expect(await count(emptyStatePresentRule, li('items'), 'const { sites } = defineProps<{ sites: Site[] }>()\nconst items = computed(() => sites.map((s) => ({ id: s.id })))')).toBe(0);
    expect(await count(emptyStatePresentRule, li('items'), 'const props = defineProps<{ sites?: Site[] }>()\nconst items = computed(() => (props.sites ?? []).map((s) => s.id))')).toBe(0);
    expect(await count(emptyStatePresentRule, li('items'), 'const props = defineProps<{ sites: Site[] }>()\nconst items = computed(() => props.sites.filter((s) => s.name.includes(query.value)))')).toBe(1);
    expect(await count(emptyStatePresentRule, li('items'), "const { data } = await useFetch('/api/sites')\nconst items = computed(() => data.value.map((s) => s.id))")).toBe(1);
  });

  it('accepts a wrapper that tests this very list', async () => {
    const box = (flag: string, inner = 'store.jobs') => `<FormContainer ${flag} empty-message="None"><Card v-for="j in ${inner}" :key="j.id" /></FormContainer>`;
    expect(await count(emptyStatePresentRule, box(':is-empty="store.jobs.length === 0"'))).toBe(0);
    expect(await count(emptyStatePresentRule, box(':is-empty="false"'))).toBe(1);
    expect(await count(emptyStatePresentRule, box(':is-empty="store.jobs.length === 0"', 'store.links'))).toBe(1);
    expect(await count(emptyStatePresentRule, '<DataList><template #empty>Nothing yet</template><Card v-for="j in jobs" :key="j.id" /></DataList>')).toBe(0);
  });
});

describe('STATES_004 share sheet', () => {
  it('needs no spinner while the system share sheet is open', async () => {
    const button = '<UButton label="Share" @click="share" />';
    expect(await count(pendingUiFeedbackRule, button, 'const share = async () => { await navigator.share({ url }) }')).toBe(0);
    expect(await count(pendingUiFeedbackRule, button, "const share = async () => { await $fetch('/api/share'); await navigator.share({ url }) }")).toBe(1);
  });
});

describe('STATES_005 composables that confirm the save', () => {
  const form = '<UForm :state="state" @submit="submit"><UButton type="submit" label="Save" /></UForm>';
  const script = "const { state, submit } = useSettingsForm('map')";
  const composable = (body: string) => ({ 'composables/useSettingsForm.ts': `export function useSettingsForm(ns: string) {\n  const toast = useToast()\n  ${body}\n}` });

  it('credits a success toast in the composable', async () => {
    expect(await count(successFeedbackPresentRule, form, script, composable("const submit = async () => { await save(); toast.add({ title: 'Saved', color: 'success' }) }"))).toBe(0);
  });
  it('does not credit one that only reports failures, or a composable that is not used', async () => {
    expect(await count(successFeedbackPresentRule, form, script, composable("const submit = () => save().catch(() => toast.add({ title: 'Failed', color: 'error' }))"))).toBe(1);
    expect(await count(successFeedbackPresentRule, form, 'const { state, submit } = useOther()', composable("toast.add({ color: 'success' })"))).toBe(1);
  });
});

describe('A11Y_005 without repeated blocks', () => {
  it('has nothing to skip on a page without header or navigation', async () => {
    expect((await run(skipLinkPresentRule, { 'app.vue': sfc('<UApp><NuxtPage /></UApp>') })).notApplicable).toBe(true);
    for (const block of ['<header>Logo</header>', '<nav />', '<AppHeader />', '<UDashboardSidebar />', '<UNavigationMenu />'])
      expect((await run(skipLinkPresentRule, { 'app.vue': sfc(`<UApp>${block}<NuxtPage /></UApp>`) })).violations, block).toHaveLength(1);
  });
});

describe('A11Y_006 Reka UI panels', () => {
  const panel = (tag: string) => `<${tag} class="rounded-md border outline-hidden"><slot /></${tag}>`;
  it('accepts a floating panel imported from reka-ui only', async () => {
    expect(await count(focusVisiblePresentRule, panel('HoverCardContent'), "import {\n  HoverCardContent,\n  HoverCardPortal,\n} from 'reka-ui'")).toBe(0);
    expect(await count(focusVisiblePresentRule, panel('HoverCardContent'), "import { HoverCardContent } from './own'")).toBe(1);
    // Users tab to a tab panel.
    expect(await count(focusVisiblePresentRule, panel('TabsContent'), "import { TabsContent } from 'reka-ui'")).toBe(1);
  });
});

describe('FORMS_003 example identifiers', () => {
  it('does not take a slug placeholder for an address', async () => {
    expect(await count(inputTypesPresentRule, '<input v-model="agent.name" placeholder="email-helper">')).toBe(0);
    expect(await count(inputTypesPresentRule, '<input v-model="contact" placeholder="e-mail">')).toBe(1);
    expect(await count(inputTypesPresentRule, '<input v-model="contact" placeholder="Your email">')).toBe(1);
    expect(await count(inputTypesPresentRule, '<input v-model="email" placeholder="email-helper">')).toBe(1);
  });
});

describe('FORMS_005 wrapped submit buttons', () => {
  it('accepts type="submit" on a project button', async () => {
    const form = (button: string) => `<UForm :state="state" @submit="save"><UInput v-model="state.a" />${button}</UForm>`;
    expect(await count(submitButtonPresentRule, form('<UiButton type="submit">Send</UiButton>'))).toBe(0);
    expect(await count(submitButtonPresentRule, form('<UiButton>Send</UiButton>'))).toBe(1);
    expect(await count(submitButtonPresentRule, form('<div type="submit">Send</div>'))).toBe(1);
  });
});

describe('Vite root in a subfolder', () => {
  it('reads frontend/index.html, not any other nested page', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nuxt-ui-scan-'));
    try {
      for (const f of ['frontend/index.html', 'reports/index.html']) {
        fs.mkdirSync(path.join(root, path.dirname(f)), { recursive: true });
        fs.writeFileSync(path.join(root, f), '<title>x</title>');
      }
      expect(listFilesSync(root)).toEqual(['frontend/index.html']);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
