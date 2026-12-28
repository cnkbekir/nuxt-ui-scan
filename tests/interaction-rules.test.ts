import { describe, expect, it } from 'vitest';
import { commandPaletteShortcutRule } from '../src/rules/interaction/command-palette-shortcut.js';
import { toastFeedbackPresentRule } from '../src/rules/interaction/toast-feedback-present.js';
import { mobileNavPresentRule } from '../src/rules/interaction/mobile-nav-present.js';
import { breadcrumbNavPresentRule } from '../src/rules/interaction/breadcrumb-nav-present.js';
import { modalConfirmationRule } from '../src/rules/interaction/modal-confirmation.js';
import { overlayVModelOpenRule } from '../src/rules/interaction/overlay-v-model-open.js';
import { run, runTemplate, sfc } from './helpers.js';

describe('INTERACTION_001 command palette shortcut', () => {
  it('is n/a without command palette', async () => {
    expect((await runTemplate(commandPaletteShortcutRule, '<div />')).notApplicable).toBe(true);
  });

  it('passes with UDashboardSearch or UCommandPalette + defineShortcuts', async () => {
    expect((await runTemplate(commandPaletteShortcutRule, '<UDashboardSearch />')).passed).toBe(true);
    expect((await runTemplate(commandPaletteShortcutRule, '<UCommandPalette />', 'defineShortcuts({ meta_k: () => {} })')).passed).toBe(true);
  });

  it('fails when UCommandPalette has no shortcut', async () => {
    expect((await runTemplate(commandPaletteShortcutRule, '<UCommandPalette />')).passed).toBe(false);
  });
});

describe('INTERACTION_002 toast feedback (suggestion)', () => {
  it('accepts another toast library or a wrapper around useToast()', async () => {
    const form = '<UForm @submit="save" />';
    expect((await runTemplate(toastFeedbackPresentRule, form, "import { toast } from 'vue-sonner'")).passed).toBe(true);
    expect((await runTemplate(toastFeedbackPresentRule, form, 'const toast = useAppToast()')).passed).toBe(true);
    expect((await runTemplate(toastFeedbackPresentRule, form, "import { toast } from './toast-stub'")).passed).toBe(false);
  });

  it('ignores server code and in-memory .delete(key), but not a DELETE request', async () => {
    const files = { 'app.vue': sfc('<div />'), 'server/utils/ping.ts': "export const ping = () => $fetch('https://x.dev', { method: 'POST' })" };
    expect((await run(toastFeedbackPresentRule, files, 'nuxt')).notApplicable).toBe(true);
    expect((await runTemplate(toastFeedbackPresentRule, '<div />', 'selected.value.delete(id)')).notApplicable).toBe(true);
    expect((await runTemplate(toastFeedbackPresentRule, '<div />', 'axios.delete(`/api/items/${id}`)')).passed).toBe(false);
  });

  it('is n/a with no source files', async () => {
    expect((await run(toastFeedbackPresentRule, {})).notApplicable).toBe(true);
  });

  it('passes when useToast() is called and suggests otherwise', async () => {
    expect((await runTemplate(toastFeedbackPresentRule, '<div />', 'const toast = useToast()')).passed).toBe(true);
    expect((await runTemplate(toastFeedbackPresentRule, '<UForm @submit="save" />')).passed).toBe(false);
  });

  it('is n/a for read-only apps without forms or mutations', async () => {
    expect((await runTemplate(toastFeedbackPresentRule, '<div />')).notApplicable).toBe(true);
  });
});

describe('INTERACTION_003 mobile navigation (suggestion)', () => {
  it('does not take a scrolling nav that is hidden on phones, or a link to a menu page, for mobile navigation', async () => {
    expect((await runTemplate(mobileNavPresentRule, '<nav class="max-md:hidden overflow-x-auto"><a href="/">Home</a></nav>')).passed).toBe(false);
    const link = '<nav><a href="/">Home</a><a href="/docs">Docs</a><a href="/blog">Blog</a><a href="/about">About</a></nav><div class="md:hidden"><UButton to="/menu">View menu</UButton></div>';
    expect((await runTemplate(mobileNavPresentRule, link)).passed).toBe(false);
    const files = { 'Navbar.vue': sfc('<nav class="hidden md:flex"><a href="/">Home</a></nav>'), 'Sidebar.vue': sfc('<button class="md:hidden" aria-label="Toggle menu" />') };
    expect((await run(mobileNavPresentRule, files)).passed).toBe(false);
  });

  it.each([
    '<footer><nav><a href="/imprint">Imprint</a></nav></footer>',
    '<nav role="tablist"><button role="tab">One</button></nav>',
    '<nav class="flex overflow-x-auto"><a href="#a">A</a></nav>',
  ])('ignores footer links, tab strips and rows that scroll sideways: %s', async (tpl) => {
    expect((await runTemplate(mobileNavPresentRule, tpl)).notApplicable).toBe(true);
  });

  it('accepts a hand-made menu button for small screens, and still flags a nav that is just hidden there', async () => {
    const nav = '<nav class="hidden overflow-x-auto md:block"><a href="/">Home</a></nav>';
    expect((await runTemplate(mobileNavPresentRule, `${nav}<button class="md:hidden" aria-label="Toggle menu" />`)).passed).toBe(true);
    expect((await runTemplate(mobileNavPresentRule, `${nav}<div class="md:hidden"><UButton icon="i-lucide-menu" /></div>`)).passed).toBe(true);
    expect((await runTemplate(mobileNavPresentRule, `${nav}<button class="md:hidden" aria-label="Search" />`)).passed).toBe(false);
    expect((await runTemplate(mobileNavPresentRule, nav)).passed).toBe(false);
  });

  it('accepts USidebar (slideover below lg) as mobile navigation', async () => {
    expect((await runTemplate(mobileNavPresentRule, '<USidebar><UNavigationMenu :items="items" /></USidebar>')).passed).toBe(true);
  });

  it('is n/a without nav', async () => {
    expect((await runTemplate(mobileNavPresentRule, '<div>Hello</div>')).notApplicable).toBe(true);
  });

  it.each([
    '<UHeader><UNavigationMenu :items="items" /></UHeader>',
    '<UDashboardSidebar><UNavigationMenu :items="items" /></UDashboardSidebar>',
    '<nav /><USlideover />',
    '<nav /><UDrawer />',
  ])('passes: %s', async (tpl) => {
    expect((await runTemplate(mobileNavPresentRule, tpl)).passed).toBe(true);
  });

  it('suggests when nav has no mobile pattern', async () => {
    expect((await runTemplate(mobileNavPresentRule, '<nav><a href="/">Home</a><a href="/docs">Docs</a><a href="/blog">Blog</a><a href="/about">About</a></nav>')).passed).toBe(false);
  });
});

describe('INTERACTION_004 breadcrumbs for nested pages (suggestion)', () => {
  it('ignores components/pages/ and sign-in pages, and accepts the project\'s own breadcrumb', async () => {
    const own = { 'app/components/pages/auth/fields/Login.vue': sfc('<div />'), 'app/pages/auth/reset/[token].vue': sfc('<div />') };
    expect((await run(breadcrumbNavPresentRule, own)).notApplicable).toBe(true);
    const deep = { 'pages/settings/team/members.vue': sfc('<h1>Team</h1>') };
    expect((await run(breadcrumbNavPresentRule, { ...deep, 'components/PageHeader.vue': sfc('<VBreadcrumbs :items="items" />') })).passed).toBe(true);
    expect((await run(breadcrumbNavPresentRule, { ...deep, ...own })).violations[0].filePath).toMatch(/pages\/settings\/team\/members\.vue$/);
  });

  it('is n/a without deeply nested pages', async () => {
    expect((await run(breadcrumbNavPresentRule, { 'pages/index.vue': sfc('<div />'), 'pages/users/index.vue': sfc('<div />') })).notApplicable).toBe(true);
  });

  it('passes when UBreadcrumb exists and suggests otherwise', async () => {
    expect((await run(breadcrumbNavPresentRule, { 'pages/settings/team/members.vue': sfc('<UBreadcrumb :items="items" />') })).passed).toBe(true);
    expect((await run(breadcrumbNavPresentRule, { 'pages/settings/team/members.vue': sfc('<h1>Team</h1>') })).passed).toBe(false);
  });
});

describe('INTERACTION_005 modal confirmation (suggestion)', () => {
  it('ignores clearing local UI state (picked files, toasts)', async () => {
    const tpl = '<UFileUpload v-model="f"><template #actions="{ removeFile }"><UButton @click="removeFile()" /></template></UFileUpload><UButton @click="removeToast" />';
    expect((await runTemplate(modalConfirmationRule, tpl)).notApplicable).toBe(true);
  });

  it('is n/a without destructive click handlers', async () => {
    expect((await runTemplate(modalConfirmationRule, '<UButton @click="saveItem()">Save</UButton>')).notApplicable).toBe(true);
  });

  it('passes when confirmation modal, useOverlay(), or confirm() is used', async () => {
    expect((await runTemplate(modalConfirmationRule, '<UButton @click="deleteItem()">Delete</UButton><UModal />')).passed).toBe(true);
    expect((await runTemplate(modalConfirmationRule, '<UButton @click="deleteItem()">Delete</UButton>', 'const overlay = useOverlay()')).passed).toBe(true);
    expect((await runTemplate(modalConfirmationRule, '<UButton @click="removeRow()">Remove</UButton>', 'if (confirm("Sure?")) {}')).passed).toBe(true);
  });

  it.each([
    ['removeRow(index)', 'const rows = ref([{}])\nconst removeRow = (index: number) => { if (rows.value.length > 1) { rows.value.splice(index, 1) } }'],
    ['removeItem', 'function removeItem() { state.items.pop() }'],
    ['() => remove(index)', "function remove(index: number) { emit('update', props.ids.filter((_, at) => at !== index)) }"],
    ['removeHeader(key)', 'const removeHeader = (key) => { const next = { ...headers.value }; delete next[key]; headers.value = next }'],
    ['removeRow(i)', 'function removeRow(i) { field.value.rows.splice(i, 1); sync() }\nfunction sync() { model.value = field.value }'],
    ['removeLink', "function removeLink() { editor.value?.chain().focus().extendMarkRange('link').unsetLink().run() }"],
  ])('ignores taking an entry out of a list held in memory: %s', async (handler, script) => {
    expect((await runTemplate(modalConfirmationRule, `<UButton @click="${handler}" />`, script)).notApplicable).toBe(true);
  });

  it.each([
    ['removeKey(id)', "async function removeKey(id) { keys.value = keys.value.filter((k) => k.id !== id); await $fetch(`/api/keys/${id}`, { method: 'DELETE' }) }"],
    ['deleteFile', 'function deleteFile() { router.delete(`/files/${id}`) }'],
    ['deleteColumn(i)', 'function deleteColumn(i) { boardStore.deleteColumn(i) }'],
    ['removeItem(i)', 'function removeItem(i) { items.value.splice(i, 1); save() }\nasync function save() { await api.put(items.value) }'],
    ['removeNote(i)', "const notes = useLocalStorage('notes', [])\nfunction removeNote(i) { notes.value.splice(i, 1) }"],
    ['remove(id)', "function remove(id) { emit('delete', id) }"],
    ['deleteTodo(todo)', "const { mutate: deleteTodo } = useMutation({ mutation: (todo) => $fetch(`/api/todos/${todo.id}`, { method: 'DELETE' }) })"],
    ['remove(id)', 'function remove(id) { remove(id) }'],
    ['removeRow(i), deleteOnServer(id)', "const removeRow = (i) => rows.value.splice(i, 1)\nconst deleteOnServer = (id) => $fetch('/api/' + id, { method: 'DELETE' })"],
    ['deleteAccount(id)', "function deleteAccount(id) { deleted.value = true; axios.get('/api/account/delete/' + id) }"],
    ['deleteAccount()', "function deleteAccount() { deleted.value = true; router.push('/account/delete') }"],
    ['deleteAccount()', "function deleteAccount() { window.location.href = '/account/delete' }"],
  ])('still suggests one when data is deleted for good: %s', async (handler, script) => {
    expect((await runTemplate(modalConfirmationRule, `<UButton @click="${handler}" />`, script)).passed).toBe(false);
  });

  it('suggests when destructive click has no confirmation', async () => {
    expect((await runTemplate(modalConfirmationRule, '<UButton @click="deleteItem()">Delete</UButton>')).passed).toBe(false);
  });
});

describe('INTERACTION_006 overlay v-model:open', () => {
  it('is n/a without overlay components', async () => {
    expect((await runTemplate(overlayVModelOpenRule, '<UButton />')).notApplicable).toBe(true);
  });

  it('flags bare v-model on overlays and passes with v-model:open', async () => {
    expect((await runTemplate(overlayVModelOpenRule, '<UModal v-model="isOpen" title="Confirm" />')).passed).toBe(false);
    expect((await runTemplate(overlayVModelOpenRule, '<UDrawer v-model="open" title="Menu" />')).passed).toBe(false);
    expect((await runTemplate(overlayVModelOpenRule, '<UModal v-model:open="isOpen" title="Confirm" />')).passed).toBe(true);
    expect((await runTemplate(overlayVModelOpenRule, '<UModal title="Confirm" />')).passed).toBe(true);
  });

  it.each(['USidebar', 'UDashboardSidebar', 'UDashboardSearch', 'UCollapsible'])('covers <%s>, whose model is open', async (tag) => {
    expect((await runTemplate(overlayVModelOpenRule, `<${tag} v-model="open" />`)).passed).toBe(false);
    expect((await runTemplate(overlayVModelOpenRule, `<${tag} v-model:open="open" />`)).passed).toBe(true);
  });

  it('leaves components whose v-model is the value alone (UFileUpload, UChatPrompt)', async () => {
    expect((await runTemplate(overlayVModelOpenRule, '<UFileUpload v-model="files" />')).notApplicable).toBe(true);
  });
});
