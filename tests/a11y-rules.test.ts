import { describe, expect, it } from 'vitest';
import { buttonAriaLabelRule } from '../src/rules/a11y/button-aria-label.js';
import { imageAltPresentRule } from '../src/rules/a11y/image-alt-present.js';
import { formFieldLabelingRule } from '../src/rules/a11y/form-field-labeling.js';
import { headingHierarchyRule } from '../src/rules/a11y/heading-hierarchy.js';
import { skipLinkPresentRule } from '../src/rules/a11y/skip-link-present.js';
import { focusVisiblePresentRule } from '../src/rules/a11y/focus-visible-present.js';
import { keyboardNavAvailableRule } from '../src/rules/a11y/keyboard-nav-available.js';
import { overlayAccessibleTitleRule } from '../src/rules/a11y/overlay-accessible-title.js';
import { run, runTemplate, sfc } from './helpers.js';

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
  it('still flags an image that labels a link inside an aria-hidden wrapper', async () => {
    expect((await runTemplate(imageAltPresentRule, '<div aria-hidden="true"><a href="/"><img src="/logo.png"></a></div>')).passed).toBe(false);
  });

  it('flags img and NuxtImg without alt', async () => {
    const r = await runTemplate(imageAltPresentRule, '<img src="/a.png"><NuxtImg src="/b.png" />');
    expect(r.violations).toHaveLength(2);
  });

  it.each([
    '<img src="/a.png" alt="">',
    '<img :src="src" :alt="title">',
    '<img src="/a.png" role="presentation">',
    '<img src="/a.png" aria-hidden="true">',
    '<div aria-hidden="true" class="reflection"><div><img :src="item.image"></div></div>',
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

describe('A11Y_003 date and time inputs', () => {
  it('flags an unlabeled UInputDate / UInputTime and passes one in a labeled UFormField', async () => {
    expect((await runTemplate(formFieldLabelingRule, '<UInputDate v-model="day" />')).passed).toBe(false);
    expect((await runTemplate(formFieldLabelingRule, '<UInputTime v-model="at" />')).passed).toBe(false);
    expect((await runTemplate(formFieldLabelingRule, '<UFormField label="Start"><UInputDate v-model="day" /></UFormField>')).passed).toBe(true);
  });
});

describe('A11Y_003 controls hidden from assistive tech', () => {
  it('skips a visual-only control with aria-hidden and tabindex="-1", not one that stays focusable', async () => {
    const hidden = '<button @click="t = !t"><USwitch :model-value="t" tabindex="-1" aria-hidden="true" class="pointer-events-none" /><span>Include stats</span></button>';
    expect((await runTemplate(formFieldLabelingRule, hidden)).passed).toBe(true);
    expect((await runTemplate(formFieldLabelingRule, '<USwitch v-model="t" aria-hidden="true" />')).passed).toBe(false);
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

describe('A11Y_004 v-if branches', () => {
  it('does not compare headings in branches that never render together', async () => {
    const tpl = '<div v-if="user"><h1>Hi</h1><h2>Stats</h2></div><div v-else-if="loading"><h2>Loading</h2></div><div v-else><h3>Sign in</h3></div>';
    // <h3> only follows headings in other branches; in its own branch it is the first heading.
    expect((await runTemplate(headingHierarchyRule, tpl)).passed).toBe(true);
  });

  it('still flags a skip inside one branch', async () => {
    const tpl = '<div v-if="user"><h1>Hi</h1><h3>Stats</h3></div><div v-else><h2>Sign in</h2></div>';
    expect((await runTemplate(headingHierarchyRule, tpl)).violations).toHaveLength(1);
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

  it('counts the heading a project component renders between two headings, without reporting it', async () => {
    const band = sfc('<section><h2 class="text-2xl">{{ heading }}</h2><slot /></section>');
    const page = sfc('<h1>Loyalty</h1><PageSectionBand :heading="t(\'how.title\')"><h3>Earn points</h3></PageSectionBand>');
    expect((await run(headingHierarchyRule, { 'app/components/PageSectionBand.vue': band, 'app/pages/loyalty.vue': page })).passed).toBe(true);
    // A component heading that does not fit (an <h4> right after the page's <h1>) neither fills the gap nor is reported.
    const deep = sfc('<h4>{{ title }}</h4>');
    const parent = sfc('<h1>Page</h1><FeatureTile title="x" /><h3>Next</h3>');
    const r = await run(headingHierarchyRule, { 'app/components/FeatureTile.vue': deep, 'app/pages/index.vue': parent });
    expect(r.violations.map((v) => v.evidence)).toEqual(['<h3>']);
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
    expect((await runTemplate(skipLinkPresentRule, '<header>Logo</header><main />')).passed).toBe(false);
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

describe('A11Y_006 Nuxt UI :ui slots', () => {
  it.each([
    `<UModal v-model:open="open" :ui="{ content: 'sm:max-w-4xl border-0 ring-0 focus:outline-none' }" />`,
    `<USlideover :ui="{ content: 'outline-none max-w-md' }" />`,
    `<UCommandPalette :ui="{ viewport: 'outline-none', input: 'h-12' }" />`,
    `<u-modal :ui="{ content: 'focus:outline-none' }" />`,
  ])('passes slots Nuxt UI already styles with focus:outline-none: %s', async (tpl) => {
    expect((await runTemplate(focusVisiblePresentRule, tpl)).passed).toBe(true);
  });

  it('still flags the same removal on a focusable slot', async () => {
    expect((await runTemplate(focusVisiblePresentRule, `<UModal :ui="{ close: 'outline-none' }" />`)).passed).toBe(false);
    expect((await runTemplate(focusVisiblePresentRule, `<UInput :ui="{ base: 'focus:outline-none' }" aria-label="q" />`)).passed).toBe(false);
  });

  it('passes a link that draws its indicator through group-has-focus-visible', async () => {
    const tpl = '<article class="group"><NuxtLink to="/w" class="focus-visible:outline-none group-has-focus-visible:underline">W</NuxtLink></article>';
    expect((await runTemplate(focusVisiblePresentRule, tpl)).passed).toBe(true);
  });
});

describe('A11Y_006 CSS focus styles', () => {
  it('accepts a :focus-visible rule for the element class in <style> or a stylesheet', async () => {
    const sfcWithStyle = `<template><canvas class="globe outline-none" tabindex="0" /><button class="row outline-none">x</button></template>
<style scoped>
.wrap:has(.globe:focus-visible)::after { outline: 2px solid var(--ui-primary); }
</style>`;
    const r = await run(focusVisiblePresentRule, {
      'app/components/Globe.vue': sfcWithStyle,
      'app/assets/css/sidebar.css': '.row:focus-visible { box-shadow: 0 0 0 2px var(--ui-primary); }',
    });
    expect(r.passed).toBe(true);
  });

  it('keeps scoped styles to their component and only credits the focused compound', async () => {
    const r = await run(focusVisiblePresentRule, {
      'app/components/A.vue': '<template><i /></template>\n<style scoped>.row:focus-visible { box-shadow: 0 0 0 2px red; }</style>',
      'app/components/B.vue': '<template><button class="row outline-none">x</button><div tabindex="0" class="card outline-none">y</div></template>',
      'app/assets/main.css': '.card .btn:focus-visible { box-shadow: 0 0 0 2px red; }\n.ghost:focus { outline: none; box-shadow: none; }',
      'app/components/C.vue': '<template><button class="ghost outline-none">z</button></template>',
    });
    expect(r.violations).toHaveLength(3);
  });

  it('does not count a CSS rule that only removes the outline', async () => {
    const r = await run(focusVisiblePresentRule, {
      'app/components/Row.vue': '<template><button class="row outline-none">x</button></template>\n<style>.row:focus { outline: none; }</style>',
    });
    expect(r.passed).toBe(false);
  });

  it('ignores the decorative tab indicator slot in :ui', async () => {
    const r = await runTemplate(focusVisiblePresentRule, `<UTabs :items="items" :ui="{ indicator: 'focus:outline-none rounded' }" />`);
    expect(r.passed).toBe(true);
  });
});

describe('A11Y_006 element and global focus rules', () => {
  it('ignores elements that cannot take focus, but not focusable ones', async () => {
    expect((await runTemplate(focusVisiblePresentRule, '<h1 class="text-5xl focus:outline-none">{{ name }}</h1>')).passed).toBe(true);
    expect((await runTemplate(focusVisiblePresentRule, '<div tabindex="0" class="outline-none">x</div>')).passed).toBe(false);
    expect((await runTemplate(focusVisiblePresentRule, '<div contenteditable class="outline-none">x</div>')).passed).toBe(false);
    expect((await runTemplate(focusVisiblePresentRule, '<div v-bind="attrs" class="outline-none">x</div>')).passed).toBe(false);
  });

  it('accepts *:focus-visible / tag:focus-visible rules, including @apply bodies', async () => {
    const tpl = '<template><button class="outline-none">x</button></template>';
    const universal = await run(focusVisiblePresentRule, {
      'app/components/Bar.vue': tpl,
      'app/assets/css/main.css': '*:focus-visible {\n  @apply outline-none ring-2 ring-(--ui-primary)/30;\n}',
    });
    expect(universal.passed).toBe(true);
    const byTag = await run(focusVisiblePresentRule, { 'app/components/Bar.vue': tpl, 'app/assets/css/main.css': 'button:focus-visible { outline: 2px solid var(--ui-primary); }' });
    expect(byTag.passed).toBe(true);
    const otherTag = await run(focusVisiblePresentRule, { 'app/components/Bar.vue': tpl, 'app/assets/css/main.css': 'a:focus-visible { outline: 2px solid red; }' });
    expect(otherTag.passed).toBe(false);
    const removesOnly = await run(focusVisiblePresentRule, { 'app/components/Bar.vue': tpl, 'app/assets/css/main.css': '*:focus { @apply outline-none; }' });
    expect(removesOnly.passed).toBe(false);
    const hasOnly = await run(focusVisiblePresentRule, { 'app/components/Bar.vue': tpl, 'app/assets/css/main.css': '.card:has(input:focus-visible) { outline: 2px solid red; }' });
    expect(hasOnly.passed).toBe(false);
  });

  it('does not credit scoped, attribute or non-drawing global rules', async () => {
    const tpl = '<template><button class="outline-none">x</button></template>';
    for (const css of [
      '.card button:focus-visible { outline: 2px solid blue; }',
      '.sidebar :focus-visible { outline: 2px solid blue; }',
      'button[data-kb]:focus-visible { outline: 2px solid; }',
      'button:focus-within { outline: 2px solid; }',
      'button:focus-visible { @apply outline-offset-2; }',
      'button:focus-visible { @apply ring-offset-2 bg-no-repeat; }',
      'button:focus-visible { @apply hover:ring-2; }',
    ]) {
      expect((await run(focusVisiblePresentRule, { 'app/components/Bar.vue': tpl, 'app/assets/css/main.css': css })).passed, css).toBe(false);
    }
  });

  it('reads tabIndex / contentEditable in any case', async () => {
    expect((await runTemplate(focusVisiblePresentRule, '<div tabIndex="0" class="outline-none" @keydown.enter="go">Go</div>')).passed).toBe(false);
    expect((await runTemplate(focusVisiblePresentRule, '<div :tabIndex="0" class="outline-none">Go</div>')).passed).toBe(false);
    expect((await runTemplate(focusVisiblePresentRule, '<p contentEditable="true" class="outline-none">Go</p>')).passed).toBe(false);
  });
});

describe('A11Y_006 focus-visible removal', () => {
  it('does not treat focus-visible:outline-none as a replacement indicator', async () => {
    const r = await runTemplate(focusVisiblePresentRule, '<button class="outline-none focus-visible:outline-none">x</button>');
    expect(r.passed).toBe(false);
  });

  it('accepts a group parent whose child draws the ring with group-focus-visible:', async () => {
    const tpl = '<button class="group flex focus-visible:outline-none"><span class="rounded group-focus-visible:ring-2 group-focus-visible:ring-primary" /></button>';
    expect((await runTemplate(focusVisiblePresentRule, tpl)).passed).toBe(true);
    const noDraw = '<button class="group focus-visible:outline-none"><span class="group-hover:ring-2" /></button>';
    expect((await runTemplate(focusVisiblePresentRule, noDraw)).passed).toBe(false);
  });

  it('does not count zeroing utilities or another group as an indicator', async () => {
    for (const cls of ['outline-none focus-visible:ring-0', 'outline-none focus-visible:outline-none!', 'outline-none focus:border-none']) {
      expect((await runTemplate(focusVisiblePresentRule, `<button class="${cls}">x</button>`)).passed, cls).toBe(false);
    }
    const otherGroup = '<button class="group/btn outline-none"><span class="group/badge"><i class="group-focus-visible/badge:ring-2" /></span></button>';
    expect((await runTemplate(focusVisiblePresentRule, otherGroup)).passed).toBe(false);
    const named = '<button class="group/btn outline-none"><i class="group-focus-visible/btn:ring-2" /></button>';
    expect((await runTemplate(focusVisiblePresentRule, named)).passed).toBe(true);
  });

  it('still accepts real focus-visible / focus styles', async () => {
    for (const cls of ['outline-none focus-visible:ring-2', 'focus:outline-none focus:ring-2', 'outline-none focus-visible:outline-2', 'focus:outline-none focus-within:bg-muted']) {
      expect((await runTemplate(focusVisiblePresentRule, `<button class="${cls}">x</button>`)).passed, cls).toBe(true);
    }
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

describe('A11Y_007 keyboard alternatives', () => {
  it('accepts a clickable element whose action a keyboard control in the template also runs', async () => {
    const tpl = `<UInput :model-value="value" readonly><template #trailing><UButton icon="i-copy" aria-label="Copy" @click="copyValue" /></template></UInput>
<div class="absolute inset-0" @click="copyValue" />
<tr @click="selectNode(step.id)"><td><button type="button" @click.stop="selectNode(step.id)">Select</button></td></tr>
<div @click="toggle(page.path)"><UCheckbox :model-value="selected" /></div>`;
    expect((await runTemplate(keyboardNavAvailableRule, tpl)).passed).toBe(true);
  });

  it('does not count disabled or tabindex="-1" controls as the keyboard alternative', async () => {
    const tpl = '<UButton disabled @click="openPanel">Open</UButton><button tabindex="-1" @click="openPanel">Open</button><div @click="openPanel">Open</div>';
    expect((await runTemplate(keyboardNavAvailableRule, tpl)).violations).toHaveLength(1);
  });

  it('still flags a click-only action', async () => {
    const r = await runTemplate(keyboardNavAvailableRule, '<div @click="openDetails(item)">Item</div><UButton @click="save">Save</UButton>');
    expect(r.violations).toHaveLength(1);
  });
});

describe('A11Y_007 clickable non-interactive elements', () => {
  it.each([
    '<span class="contents" @click="open = true"><slot /></span>',
    '<article @click="open"><NuxtLink :to="url">Product</NuxtLink></article>',
    '<div @click="focusEditor"><UEditor v-model="content" /></div>',
    '<div class="p-2" @click="touched = true"><USlider v-model="volume" aria-label="Volume" /></div>',
  ])('passes wrappers whose click comes from a real control inside: %s', async (tpl) => {
    expect((await runTemplate(keyboardNavAvailableRule, tpl)).passed).toBe(true);
  });

  it.each([
    '<div class="task-bg" @click.self="closeModal"><NuxtPage /></div>',
    '<div class="fixed inset-0 z-40 bg-black/50 md:hidden" @click="sidebarOpen = false" />',
    '<li @click.capture="track(index)"><ProductCard :product="p" /></li>',
    '<div role="option" :aria-selected="active" @click="pick(node)">{{ node.label }}</div>',
    '<UPopover><UButton icon="i-share" aria-label="Share" /><template #content="{ close }"><span class="p-2 block" @click="close">Not available</span></template></UPopover>',
  ])('passes mouse-only conveniences with a keyboard path elsewhere: %s', async (tpl) => {
    expect((await runTemplate(keyboardNavAvailableRule, tpl)).passed).toBe(true);
  });

  it('still flags @click.capture on plain text, and .self / backdrop clicks that do more than dismiss', async () => {
    expect((await runTemplate(keyboardNavAvailableRule, '<div @click.capture="open"><span>Row</span></div>')).passed).toBe(false);
    expect((await runTemplate(keyboardNavAvailableRule, '<div role="navigation" @click.self="beginPathEdit"><span>/</span></div>')).passed).toBe(false);
    expect((await runTemplate(keyboardNavAvailableRule, '<div class="fixed inset-0" @click="openPalette" />')).passed).toBe(false);
    expect((await runTemplate(keyboardNavAvailableRule, '<div class="fixed inset-0" @click="if (err !== null) retry()" />')).passed).toBe(false);
    expect((await runTemplate(keyboardNavAvailableRule, '<div @click.self="discloseSecret()"><span>x</span></div>')).passed).toBe(false);
    expect((await runTemplate(keyboardNavAvailableRule, '<UPopover><template #content><span @click="selectPlan(p)">Pro</span></template></UPopover>')).passed).toBe(false);
    for (const handler of ['() => { close(); openEditProfile = true }', 'clear()', 'closeAndDelete(item)', 'closeAndDelete()', 'analyticsEnabled = false']) {
      const tpl = `<UPopover><template #content="{ close }"><div @click="${handler}">Edit</div></template></UPopover>`;
      expect((await runTemplate(keyboardNavAvailableRule, tpl)).passed, handler).toBe(false);
    }
    const locked = '<UModal :dismissible="false" title="Confirm"><template #body="{ close }"><span @click="close()">Close</span></template></UModal>';
    expect((await runTemplate(keyboardNavAvailableRule, locked)).passed).toBe(false);
    expect((await runTemplate(keyboardNavAvailableRule, '<div @click.capture="openItem(item)"><UIcon name="i-lucide-file" /><span>{{ item.name }}</span></div>')).passed).toBe(false);
    expect((await runTemplate(keyboardNavAvailableRule, '<div class="fixed inset-0" @click="handleCollapseSidebar" />')).passed).toBe(true);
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
    const visuallyHidden = '<UModal v-model:open="open"><template #body><VisuallyHidden><DialogTitle>Loading</DialogTitle></VisuallyHidden><USpinner /></template></UModal>';
    expect((await runTemplate(overlayAccessibleTitleRule, visuallyHidden)).passed).toBe(true);
    const nested = '<UModal v-model:open="a"><template #body><UModal v-model:open="b"><template #body><DialogTitle>Inner</DialogTitle></template></UModal></template></UModal>';
    expect((await runTemplate(overlayAccessibleTitleRule, nested)).violations).toHaveLength(1);
  });
});
