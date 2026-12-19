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
    expect((await runTemplate(mobileNavPresentRule, '<nav><a href="/">Home</a></nav>')).passed).toBe(false);
  });
});

describe('INTERACTION_004 breadcrumbs for nested pages (suggestion)', () => {
  it('is n/a without deeply nested pages', async () => {
    expect((await run(breadcrumbNavPresentRule, { 'pages/index.vue': sfc('<div />'), 'pages/users/index.vue': sfc('<div />') })).notApplicable).toBe(true);
  });

  it('passes when UBreadcrumb exists and suggests otherwise', async () => {
    expect((await run(breadcrumbNavPresentRule, { 'pages/settings/team/members.vue': sfc('<UBreadcrumb :items="items" />') })).passed).toBe(true);
    expect((await run(breadcrumbNavPresentRule, { 'pages/settings/team/members.vue': sfc('<div />') })).passed).toBe(false);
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
