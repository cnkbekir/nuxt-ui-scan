import { describe, expect, it } from 'vitest';
import { buttonAriaLabelRule } from '../src/rules/a11y/button-aria-label.js';
import { imageAltPresentRule } from '../src/rules/a11y/image-alt-present.js';
import { formFieldLabelingRule } from '../src/rules/a11y/form-field-labeling.js';
import { headingHierarchyRule } from '../src/rules/a11y/heading-hierarchy.js';
import { skipLinkPresentRule } from '../src/rules/a11y/skip-link-present.js';
import { focusVisiblePresentRule } from '../src/rules/a11y/focus-visible-present.js';
import { keyboardNavAvailableRule } from '../src/rules/a11y/keyboard-nav-available.js';
import { overlayAccessibleTitleRule } from '../src/rules/a11y/overlay-accessible-title.js';
import { runTemplate } from './helpers.js';

describe('A11Y_001 icon-only buttons', () => {
  it('flags icon-only UButton without a name', async () => {
    const r = await runTemplate(buttonAriaLabelRule, '<UButton icon="i-lucide-trash" @click="del" />');
    expect(r.passed).toBe(false);
    expect(r.violations[0].line).toBe(2);
  });

  it.each([
    '<UButton icon="i-lucide-trash" aria-label="Delete" />',
    '<UButton icon="i-lucide-trash" :aria-label="t(\'delete\')" />',
    '<UButton icon="i-lucide-trash" label="Delete" />',
    '<UButton icon="i-lucide-trash">Delete</UButton>',
    '<UButton icon="i-lucide-trash">{{ t("delete") }}</UButton>',
    '<UButton icon="i-lucide-trash" v-bind="btnProps" />',
    '<UButton label="Save" />',
  ])('passes: %s', async (tpl) => {
    expect((await runTemplate(buttonAriaLabelRule, tpl)).passed).toBe(true);
  });

  it('does not treat aria-label as label (old substring bug) and checks kebab-case', async () => {
    const r = await runTemplate(buttonAriaLabelRule, '<u-button icon="i-x" />');
    expect(r.passed).toBe(false);
  });

  it('flags native buttons containing only an icon', async () => {
    const r = await runTemplate(buttonAriaLabelRule, '<button @click="close"><UIcon name="i-lucide-x" /></button>');
    expect(r.passed).toBe(false);
  });

  it('ignores content inside a later sibling (old indexOf bug)', async () => {
    const r = await runTemplate(buttonAriaLabelRule, '<div><UButton icon="i-x"></UButton><span>Text</span></div>');
    expect(r.passed).toBe(false);
  });
});

describe('A11Y_002 image alt', () => {
  it('flags img and NuxtImg without alt', async () => {
    const r = await runTemplate(imageAltPresentRule, '<img src="/a.png"><NuxtImg src="/b.png" />');
    expect(r.violations).toHaveLength(2);
  });

  it.each([
    '<img src="/a.png" alt="">',
    '<img :src="src" :alt="title">',
    '<img src="/a.png" role="presentation">',
    '<img src="/a.png" aria-hidden="true">',
    '<UAvatar text="AB" />',
    '<UAvatar src="/u.png" alt="Ada" />',
  ])('passes: %s', async (tpl) => {
    expect((await runTemplate(imageAltPresentRule, tpl)).passed).toBe(true);
  });

  it('flags UAvatar with src and no alt', async () => {
    expect((await runTemplate(imageAltPresentRule, '<UAvatar src="/u.png" />')).passed).toBe(false);
  });
});

describe('A11Y_003 form control labels', () => {
  it('accepts a <label :for> bound to the same expression as the control :id (useId)', async () => {
    const tpl = '<label :for="id" class="sr-only">Qty</label><UInputNumber :id="id" v-model="qty" />';
    expect((await runTemplate(formFieldLabelingRule, tpl)).passed).toBe(true);
    const other = '<label :for="otherId">Qty</label><UInputNumber :id="id" v-model="qty" />';
    expect((await runTemplate(formFieldLabelingRule, other)).passed).toBe(false);
  });

  it('flags an unlabeled USelect', async () => {
    expect((await runTemplate(formFieldLabelingRule, '<USelect v-model="x" :items="items" />')).passed).toBe(false);
  });

  it('flags a control inside UFormField without label', async () => {
    expect((await runTemplate(formFieldLabelingRule, '<UFormField name="a"><UInput v-model="a" /></UFormField>')).passed).toBe(false);
  });

  it.each([
    '<UFormField label="Name"><UInput v-model="a" /></UFormField>',
    '<UFormField><template #label>Name</template><UInput v-model="a" /></UFormField>',
    '<UInput v-model="a" aria-label="Name" />',
    '<label>Name <input v-model="a"></label>',
    '<label for="n">Name</label><input id="n" v-model="a">',
    '<UCheckbox v-model="a" label="Agree" />',
    '<input type="hidden" name="t">',
    '<input type="file" class="hidden" accept="image/*">',
    '<input type="file" hidden>',
    '<UInput v-model="a" placeholder="Search" />',
  ])('passes: %s', async (tpl) => {
    expect((await runTemplate(formFieldLabelingRule, tpl)).passed).toBe(true);
  });

  it('only uses the nearest UFormField', async () => {
    const tpl = '<UFormField label="Outer"><UFormField name="inner"><UInput v-model="a" /></UFormField></UFormField>';
    expect((await runTemplate(formFieldLabelingRule, tpl)).passed).toBe(false);
  });
});

describe('A11Y_003 label components', () => {
  it('accepts <ULabel for> / <Label for> targeting the control id', async () => {
    const r = await runTemplate(
      formFieldLabelingRule,
      '<ULabel for="speed">Speed</ULabel><USlider id="speed" v-model="speed" /><Label :for="id">Name</Label><input :id="id" v-model="name" />'
    );
    expect(r.passed).toBe(true);
  });
});

describe('A11Y_004 heading hierarchy', () => {
  it('flags skipped levels', async () => {
    const r = await runTemplate(headingHierarchyRule, '<h1>A</h1><h3>B</h3>');
    expect(r.passed).toBe(false);
    expect(r.violations[0].evidence).toBe('<h3>');
  });

  it('passes sequential headings and is n/a without headings', async () => {
    expect((await runTemplate(headingHierarchyRule, '<h1>A</h1><h2>B</h2><h3>C</h3><h2>D</h2>')).passed).toBe(true);
    expect((await runTemplate(headingHierarchyRule, '<div />')).notApplicable).toBe(true);
  });
});

describe('A11Y_005 skip link (suggestion)', () => {
  it('accepts <UButton to="#main"> with a label as the skip link', async () => {
    const tpl = '<UButton to="#main" :label="$t(\'header.skipToContent\')" class="not-focus:sr-only" />';
    expect((await runTemplate(skipLinkPresentRule, tpl)).passed).toBe(true);
  });

  it('passes with a sr-only skip link', async () => {
    expect((await runTemplate(skipLinkPresentRule, '<a href="#main" class="sr-only focus:not-sr-only">Skip</a>')).passed).toBe(true);
  });
  it('suggests when missing', async () => {
    expect((await runTemplate(skipLinkPresentRule, '<div />')).passed).toBe(false);
  });
});

describe('A11Y_006 focus indicator not removed', () => {
  it.each([
    '<UCard class="has-focus-visible:ring-2"><NuxtLink to="/o" class="outline-none">Order</NuxtLink></UCard>',
    '<div class="has-[input:focus-visible]:outline-3"><input class="focus:outline-none" readonly></div>',
    '<UMain id="main" tabindex="-1" class="outline-none" />',
  ])('passes when focus is drawn elsewhere or never reachable by Tab: %s', async (tpl) => {
    expect((await runTemplate(focusVisiblePresentRule, tpl)).passed).toBe(true);
  });

  it('flags outline-none without replacement', async () => {
    expect((await runTemplate(focusVisiblePresentRule, '<button class="outline-none">x</button>')).passed).toBe(false);
    expect((await runTemplate(focusVisiblePresentRule, '<input class="focus:outline-none" aria-label="x">')).passed).toBe(false);
  });

  it.each([
    '<button class="outline-none focus-visible:ring-2">x</button>',
    '<button class="focus:outline-none focus:ring-2">x</button>',
    '<div class="focus-within:ring-2"><input class="outline-none" aria-label="x"></div>',
    '<button class="rounded">x</button>',
  ])('passes: %s', async (tpl) => {
    expect((await runTemplate(focusVisiblePresentRule, tpl)).passed).toBe(true);
  });
});

describe('A11Y_006 state variants', () => {
  it('ignores outline removal under other states (peer-focus:, hover:, group-focus:)', async () => {
    const r = await runTemplate(focusVisiblePresentRule, '<div class="peer-focus:outline-none hover:outline-0 group-focus:outline-hidden" />');
    expect(r.passed).toBe(true);
  });

  it('still flags focus:, responsive and dark variants', async () => {
    for (const cls of ['focus:outline-none', 'md:outline-none', 'dark:focus:outline-none']) {
      expect((await runTemplate(focusVisiblePresentRule, `<button class="${cls}">x</button>`)).passed, cls).toBe(false);
    }
  });
});

describe('A11Y_007 clickable non-interactive elements', () => {
  it.each([
    '<span class="contents" @click="open = true"><slot /></span>',
    '<article @click="open"><NuxtLink :to="url">Product</NuxtLink></article>',
  ])('passes wrappers whose click comes from a real control inside: %s', async (tpl) => {
    expect((await runTemplate(keyboardNavAvailableRule, tpl)).passed).toBe(true);
  });

  it('flags a clickable card whose inner button has its own click', async () => {
    const tpl = '<div @click="openCard"><span>Card</span><UButton label="Delete" @click.stop="remove" /></div>';
    expect((await runTemplate(keyboardNavAvailableRule, tpl)).passed).toBe(false);
  });

  it('still flags a clickable row with only text inside', async () => {
    const tpl = '<div @click="select(mail)"><span>{{ mail.subject }}</span><UChip /></div>';
    expect((await runTemplate(keyboardNavAvailableRule, tpl)).passed).toBe(false);
  });

  it('flags div with @click only', async () => {
    expect((await runTemplate(keyboardNavAvailableRule, '<div @click="open">Item</div>')).passed).toBe(false);
  });

  it.each([
    '<div role="button" tabindex="0" @click="open" @keydown.enter="open">Item</div>',
    '<button @click="open">Item</button>',
    '<UButton @click="open">Item</UButton>',
    '<div @click.stop>Item</div>',
    '<div @click="onLink" v-html="html" />',
  ])('passes: %s', async (tpl) => {
    expect((await runTemplate(keyboardNavAvailableRule, tpl)).passed).toBe(true);
  });
});

describe('A11Y_008 overlay accessible title', () => {
  it('is n/a without UModal/UDrawer/USlideover', async () => {
    expect((await runTemplate(overlayAccessibleTitleRule, '<div />')).notApplicable).toBe(true);
  });

  it('flags overlays missing title/slots and passes when title, aria-label, or slot is set', async () => {
    expect((await runTemplate(overlayAccessibleTitleRule, '<UModal v-model:open="open"><p>Body</p></UModal>')).passed).toBe(false);
    expect((await runTemplate(overlayAccessibleTitleRule, '<UDrawer v-model:open="open"><p>Body</p></UDrawer>')).passed).toBe(false);
    expect((await runTemplate(overlayAccessibleTitleRule, '<UModal v-model:open="open" title="Edit user" />')).passed).toBe(true);
    expect((await runTemplate(overlayAccessibleTitleRule, '<UModal v-model:open="open"><template #header><h3>Edit</h3></template></UModal>')).passed).toBe(true);
    expect((await runTemplate(overlayAccessibleTitleRule, '<UModal v-model:open="open"><template #content><UCard /></template></UModal>')).passed).toBe(true);
    expect((await runTemplate(overlayAccessibleTitleRule, '<USlideover v-model:open="open" aria-label="Filters" />')).passed).toBe(true);
  });
});
