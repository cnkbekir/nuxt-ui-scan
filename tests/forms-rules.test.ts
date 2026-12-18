import { describe, expect, it } from 'vitest';
import { uFormSchemaRule } from '../src/rules/forms/u-form-schema.js';
import { formErrorHandlingRule } from '../src/rules/forms/form-error-handling.js';
import { inputTypesPresentRule } from '../src/rules/forms/input-types-present.js';
import { requiredFieldsMarkedRule } from '../src/rules/forms/required-fields-marked.js';
import { submitButtonPresentRule } from '../src/rules/forms/submit-button-present.js';
import { placeholderNotLabelRule } from '../src/rules/forms/placeholder-not-label.js';
import { run, runTemplate, sfc } from './helpers.js';

const FIELD = '<UFormField label="Email" name="email"><UInput v-model="state.email" type="email" /></UFormField>';

describe('FORMS_001 UForm validation', () => {
  it('does not count UFormField as a form (old regex false positive)', async () => {
    const r = await runTemplate(uFormSchemaRule, `<UForm :schema="schema" :state="state">${FIELD}${FIELD}</UForm>`);
    expect(r.passed).toBe(true);
  });

  it('flags UForm without schema or validate', async () => {
    const r = await runTemplate(uFormSchemaRule, `<UForm :state="state" @submit="onSubmit">${FIELD}</UForm>`);
    expect(r.violations).toHaveLength(1);
  });

  it('accepts server-side validation mapped with setErrors()', async () => {
    const r = await runTemplate(
      uFormSchemaRule,
      `<UForm ref="form" :state="state" @submit="onSubmit">${FIELD}</UForm>`,
      'async function onSubmit() { try { await api() } catch (e) { form.value?.setErrors(e.data.errors) } }'
    );
    expect(r.passed).toBe(true);
  });

  it('accepts a form whose ref goes to a shared helper that calls setErrors()', async () => {
    const helper = 'export function handleError(error, form) { form?.value?.setErrors(toIssues(error)) }';
    const page = (call: string) =>
      sfc(`<UForm ref="leaveForm" :state="state" @submit="onLeave">${FIELD}<UButton type="submit">Leave</UButton></UForm>`, `async function onLeave() { const { error } = await api(); ${call} }`);
    for (const call of ['if (error) return handleError(error, leaveForm)', 'handleError(leaveForm.value)']) {
      expect((await run(uFormSchemaRule, { 'app/utils/handleError.ts': helper, 'app/pages/a.vue': page(call) })).passed, call).toBe(true);
    }
    // The helper must exist, and the ref must be passed, not just mentioned.
    expect((await run(uFormSchemaRule, { 'app/pages/a.vue': page('handleError(error, leaveForm)') })).passed).toBe(false);
    expect((await run(uFormSchemaRule, { 'app/utils/handleError.ts': helper, 'app/pages/a.vue': page('leaveForm.value?.reset(); handleError(error)') })).passed).toBe(false);
    for (const call of ['if (leaveForm.value) { leaveForm.value.clear() }', 'function keep(leaveForm) {}']) {
      expect((await run(uFormSchemaRule, { 'app/utils/handleError.ts': helper, 'app/pages/a.vue': page(call) })).passed, call).toBe(false);
    }
    const dollar = sfc('<UForm ref="$form" :state="s" @submit="go"><UButton type="submit">Go</UButton></UForm>', 'function go() { handleError(e, $form) }');
    expect((await run(uFormSchemaRule, { 'app/utils/handleError.ts': helper, 'app/pages/a.vue': dollar })).passed).toBe(true);
  });

  it('accepts fields that show errors the app validated (Inertia useForm, Laravel 422)', async () => {
    const tpl = `<UForm :state="form" @submit="form.post('/chapters')"><UFormField label="Title" :error="form.errors.title"><UInput v-model="form.title" /></UFormField></UForm>`;
    expect((await runTemplate(uFormSchemaRule, tpl, "const form = useForm({ title: '' })")).passed).toBe(true);
    const staticError = `<UForm :state="s" @submit="go"><UFormField label="Title" error="Required"><UInput v-model="s.t" /></UFormField></UForm>`;
    expect((await runTemplate(uFormSchemaRule, staticError)).passed).toBe(false);
  });

  it('skips forms that are never submitted (live settings containers)', async () => {
    const r = await runTemplate(uFormSchemaRule, `<UForm :state="settings">${FIELD}<button @click="reset">Reset</button></UForm>`);
    expect(r.passed).toBe(true);
    const withSubmit = await runTemplate(uFormSchemaRule, `<UForm :state="state">${FIELD}<UButton type="submit">Save</UButton></UForm>`);
    expect(withSubmit.passed).toBe(false);
    for (const button of ['<button type="submit" @click="track">Save</button>', '<UButton :type="kind">Save</UButton>']) {
      expect((await runTemplate(uFormSchemaRule, `<UForm :state="state">${FIELD}${button}</UForm>`)).passed, button).toBe(false);
    }
    const commented = await runTemplate(uFormSchemaRule, `<UForm :state="s" @submit="go">${FIELD}</UForm>`, '// form.value?.setErrors(errors)');
    expect(commented.passed).toBe(false);
  });

  it('accepts :validate and is n/a without forms', async () => {
    expect((await runTemplate(uFormSchemaRule, '<UForm :validate="v" :state="s" />')).passed).toBe(true);
    expect((await runTemplate(uFormSchemaRule, FIELD)).notApplicable).toBe(true);
  });
});

describe('FORMS_002 validation errors displayed', () => {
  it('flags validated form whose fields have no name', async () => {
    const r = await runTemplate(formErrorHandlingRule, '<UForm :schema="s" :state="st"><UFormField label="A"><UInput v-model="st.a" /></UFormField></UForm>');
    expect(r.passed).toBe(false);
  });

  it.each([
    `<UForm :schema="s" :state="st">${FIELD}</UForm>`,
    '<UForm :schema="s" :state="st" @error="onError"><UInput v-model="st.a" /></UForm>',
    '<UForm :state="st"><UInput v-model="st.a" /></UForm>',
  ])('passes: %s', async (tpl) => {
    const r = await runTemplate(formErrorHandlingRule, tpl);
    expect(r.passed).toBe(true);
  });

  it('finds named fields in child components (file name or Nuxt path name)', async () => {
    const field = sfc('<UFormGroup label="Title" name="title"><UInput v-model="state.title" /></UFormGroup>');
    const files = {
      'app/components/Templates/TemplatesFormText.vue': field,
      'app/components/connect/CompanyInfoTab.vue': field,
      'app/components/Templates/CreateForm.vue': sfc('<UForm :schema="s" :state="st"><TemplatesFormText v-model="st" /></UForm>'),
      'app/components/connect/Step.vue': sfc('<UForm :schema="s" :state="st"><LazyConnectCompanyInfoTab /></UForm>'),
    };
    expect((await run(formErrorHandlingRule, files)).passed).toBe(true);
    const unnamed = { ...files, 'app/components/connect/CompanyInfoTab.vue': sfc('<UFormField label="Name"><UInput /></UFormField>') };
    expect((await run(formErrorHandlingRule, unnamed)).violations).toHaveLength(1);
  });
});

describe('FORMS_006 field wrappers', () => {
  it('accepts controls inside a project or library field wrapper that receives a label', async () => {
    const tpl = `<input-wrapper v-bind="wrapperProps"><template #label><slot name="label" /></template><textarea :id="id" :placeholder="placeholder" /></input-wrapper>
<el-form-item label="Name"><el-input v-model="name" placeholder="Jane" /></el-form-item>
<FormField label="City"><input v-model="city" placeholder="Paris" /></FormField>`;
    expect((await runTemplate(placeholderNotLabelRule, tpl)).passed).toBe(true);
  });

  it('looks past an unlabeled inner wrapper, keeps u-prefixed project names, and needs one control per label', async () => {
    expect((await runTemplate(placeholderNotLabelRule, '<FormField label="Phone"><InputGroup><input v-model="p" placeholder="555" /></InputGroup></FormField>')).passed).toBe(true);
    expect((await runTemplate(placeholderNotLabelRule, '<UserFormField label="Email"><input v-model="e" placeholder="a@b.c" /></UserFormField>')).passed).toBe(true);
    const group = '<FormGroup label="Name"><input v-model="f" placeholder="First" /><input v-model="l" placeholder="Last" /></FormGroup>';
    expect((await runTemplate(placeholderNotLabelRule, group)).violations).toHaveLength(2);
    expect((await runTemplate(placeholderNotLabelRule, '<FormField v-bind="layout"><input v-model="e" placeholder="Email" /></FormField>')).passed).toBe(false);
  });

  it('still flags wrappers without a label and look-alike names', async () => {
    const tpl = '<input-wrapper><input v-model="a" placeholder="A" /></input-wrapper><SearchInput label="x"><input v-model="b" placeholder="B" /></SearchInput>';
    expect((await runTemplate(placeholderNotLabelRule, tpl)).violations).toHaveLength(2);
  });
});

describe('FORMS_003 slug fields', () => {
  it('does not ask for type="url" on slug / path fields', async () => {
    const r = await runTemplate(inputTypesPresentRule, '<UInput v-model="customSlug" placeholder="my-form-url" /><UInput v-model="urlPath" />');
    expect(r.passed).toBe(true);
    const full = await runTemplate(inputTypesPresentRule, '<UInput v-model="hook.url" placeholder="https://example.com/path/to/hook" /><UInput v-model="profile.website" name="website_handler" />');
    expect(full.violations).toHaveLength(2);
  });
});

describe('FORMS_003 semantic input types', () => {
  it('accepts inputmode matching the detected type (except password)', async () => {
    expect((await runTemplate(inputTypesPresentRule, '<UInput v-model="state.email" inputmode="email" autocomplete="email" />')).passed).toBe(true);
    expect((await runTemplate(inputTypesPresentRule, '<UInput v-model="state.password" inputmode="password" />')).passed).toBe(false);
  });

  it('skips always-disabled or read-only display fields, except passwords', async () => {
    expect((await runTemplate(inputTypesPresentRule, '<UInput :model-value="user?.email" disabled class="bg-muted" />')).passed).toBe(true);
    expect((await runTemplate(inputTypesPresentRule, '<UInput v-model="state.email" readonly />')).passed).toBe(true);
    expect((await runTemplate(inputTypesPresentRule, '<UInput v-model="state.email" :disabled="loading" />')).passed).toBe(false);
    expect((await runTemplate(inputTypesPresentRule, '<UInput v-model="state.password" disabled />')).passed).toBe(false);
  });

  it('flags email/password/url fields typed as text', async () => {
    const r = await runTemplate(
      inputTypesPresentRule,
      '<UInput v-model="state.email" /><UInput v-model="form.password" /><UFormField name="website"><UInput v-model="x" /></UFormField>'
    );
    expect(r.violations).toHaveLength(3);
    expect(r.violations[0].fixSuggestion).toContain('type="email"');
  });

  it.each([
    '<UInput v-model="state.email" type="email" />',
    '<UInput v-model="pw" :type="show ? \'text\' : \'password\'" />',
    '<UInput v-model="state.name" />',
    '<UInput v-model="q" icon="i-lucide-search" placeholder="Filter emails…" />',
    '<UInput v-model="state.wowzaUrl" placeholder="mp4:amazons3/bucket/file.mp4" />',
    '<input v-model="hp.website" tabindex="-1">',
  ])('passes: %s', async (tpl) => {
    expect((await runTemplate(inputTypesPresentRule, tpl)).passed).toBe(true);
  });
});

describe('FORMS_004 required fields (suggestion)', () => {
  it('does not suggest required on forms whose fields have no label (no asterisk can be drawn)', async () => {
    const tpl = '<UForm :schema="s" :state="st"><UFormField name="a"><UInput placeholder="A" /></UFormField></UForm>';
    expect((await runTemplate(requiredFieldsMarkedRule, tpl)).passed).toBe(true);
  });

  it('suggests when no field is required', async () => {
    expect((await runTemplate(requiredFieldsMarkedRule, `<UForm :schema="s" :state="st">${FIELD}</UForm>`)).passed).toBe(false);
  });
  it('passes when a field is required', async () => {
    const tpl = '<UForm :schema="s" :state="st"><UFormField label="A" name="a" required><UInput /></UFormField></UForm>';
    expect((await runTemplate(requiredFieldsMarkedRule, tpl)).passed).toBe(true);
  });
});

describe('FORMS_005 forms can be submitted', () => {
  it('flags submit button without @submit', async () => {
    const r = await runTemplate(submitButtonPresentRule, '<UForm :schema="s" :state="st"><UButton type="submit" label="Go" /></UForm>');
    expect(r.violations[0].fixSuggestion).toContain('@submit');
  });

  it('flags @submit without a submit control', async () => {
    const r = await runTemplate(submitButtonPresentRule, '<UForm :state="st" @submit="save"><UButton label="Go" @click="noop" /></UForm>');
    expect(r.passed).toBe(false);
  });

  it.each([
    '<UForm :state="st" @submit="save"><UButton type="submit" label="Go" /></UForm>',
    '<UForm :state="st" @submit="save"><button>Go</button></UForm>',
    '<UForm id="f" :state="st" @submit="save" /><UButton form="f" type="submit" label="Go" />',
    '<UForm ref="form" :state="st" @submit="save" /><UButton label="Go" @click="form.submit()" />',
  ])('passes: %s', async (tpl) => {
    expect((await runTemplate(submitButtonPresentRule, tpl)).passed).toBe(true);
  });

  it('passes when form="id" submit button lives in another component', async () => {
    const r = await run(submitButtonPresentRule, {
      'components/Form.vue': sfc('<UForm id="location-form" :state="st" @submit="save"><UInput /></UForm>'),
      'components/Modal.vue': sfc('<UModal><Form /><template #footer><UButton form="location-form" type="submit" label="Save" /></template></UModal>'),
    });
    expect(r.passed).toBe(true);
  });

  it('matches a bound :form to a bound :id', async () => {
    const tpl = '<UForm :id="formId" :state="st" @submit="save" /><UButton type="submit" :form="formId" label="Send" />';
    expect((await runTemplate(submitButtonPresentRule, tpl)).passed).toBe(true);
    const other = '<UForm :id="formId" :state="st" @submit="save" /><UButton type="submit" :form="otherId" label="Send" />';
    expect((await runTemplate(submitButtonPresentRule, other)).passed).toBe(false);
  });

  it('passes a form with a template ref that a composable submits', async () => {
    const files = {
      'components/Step.vue': sfc('<UForm ref="formRef" :state="st" @submit="save" />', 'const formRef = ref()\ndefineExpose({ submit: () => formRef.value?.submit() })'),
    };
    expect((await run(submitButtonPresentRule, files)).passed).toBe(true);
    const composable = {
      'components/Step.vue': sfc('<UForm ref="formRef" :state="st" @submit="save" />'),
      'composables/useStep.ts': 'export const next = (inputs) => inputs.form.value?.submit()',
    };
    expect((await run(submitButtonPresentRule, composable)).passed).toBe(true);
    expect((await run(submitButtonPresentRule, { 'components/Step.vue': sfc('<UForm ref="formRef" :state="st" @submit="save" />') })).passed).toBe(false);
  });
});

describe('FORMS_006 placeholder is not a label', () => {
  it('flags placeholder-only inputs', async () => {
    expect((await runTemplate(placeholderNotLabelRule, '<UInput v-model="q" placeholder="Name" />')).passed).toBe(false);
  });

  it.each([
    '<UFormField label="Name"><UInput v-model="q" placeholder="Ada" /></UFormField>',
    '<UInput v-model="q" placeholder="Search" aria-label="Search" />',
    '<UInput v-model="q" />',
    // A date value that seeds the segments, not hint text (A11Y_003 reports the missing label).
    '<UInputDate v-model="day" :placeholder="today" />',
  ])('passes: %s', async (tpl) => {
    expect((await runTemplate(placeholderNotLabelRule, tpl)).passed).toBe(true);
  });
});
