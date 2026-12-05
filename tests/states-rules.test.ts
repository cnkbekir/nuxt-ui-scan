import { describe, expect, it } from 'vitest';
import { skeletonOnFetchRule } from '../src/rules/states/skeleton-on-fetch.js';
import { errorStateHandledRule } from '../src/rules/states/error-state-handled.js';
import { emptyStatePresentRule } from '../src/rules/states/empty-state-present.js';
import { pendingUiFeedbackRule } from '../src/rules/states/pending-ui-feedback.js';
import { successFeedbackPresentRule } from '../src/rules/states/success-feedback-present.js';
import { run, runTemplate, sfc } from './helpers.js';

describe('STATES_001 loading state for non-blocking fetches', () => {
  it('is n/a for awaited non-lazy fetches', async () => {
    expect((await runTemplate(skeletonOnFetchRule, '<div />', 'const { data } = await useFetch("/api/users")')).notApplicable).toBe(true);
  });

  it('flags non-awaited or lazy fetches without pending/status', async () => {
    expect((await runTemplate(skeletonOnFetchRule, '<div />', 'const { data } = useLazyFetch("/api/users")')).passed).toBe(false);
    expect((await runTemplate(skeletonOnFetchRule, '<div />', 'const { data } = await useFetch("/api/users", { lazy: true })')).passed).toBe(false);
    expect((await runTemplate(skeletonOnFetchRule, '<div />', 'const { data } = useFetch("/api/users")')).passed).toBe(false);
  });

  it('passes when status, asyncStatus, or res.pending is read', async () => {
    expect((await runTemplate(skeletonOnFetchRule, '<USkeleton v-if="status === \'pending\'" />', 'const { data, status } = useLazyFetch("/api/users")')).passed).toBe(true);
    expect((await runTemplate(skeletonOnFetchRule, '<USkeleton v-if="asyncStatus === \'loading\'" />', 'const { data, asyncStatus } = useQuery({ key: ["u"], query: fn })')).passed).toBe(true);
    expect((await runTemplate(skeletonOnFetchRule, '<USkeleton v-if="res.pending" />', 'const res = useFetch("/api/users")')).passed).toBe(true);
  });
});

describe('STATES_002 fetch errors handled', () => {
  it('is n/a without fetches', async () => {
    expect((await runTemplate(errorStateHandledRule, '<div />')).notApplicable).toBe(true);
  });

  it('flags fetch without error handling', async () => {
    expect((await runTemplate(errorStateHandledRule, '<div />', 'const { data } = await useFetch("/api/users")')).passed).toBe(false);
  });

  it('passes when error is destructured, accessed via binding, spread, or inside NuxtErrorBoundary', async () => {
    expect((await runTemplate(errorStateHandledRule, '<div />', 'const { data, error } = await useFetch("/api/users")')).passed).toBe(true);
    expect((await runTemplate(errorStateHandledRule, '<div v-if="res.error" />', 'const res = await useFetch("/api/users")')).passed).toBe(true);
    expect((await runTemplate(errorStateHandledRule, '<div />', 'const { data, ...rest } = await useFetch("/api/users")')).passed).toBe(true);
    expect((await runTemplate(errorStateHandledRule, '<NuxtErrorBoundary><div /></NuxtErrorBoundary>', 'const { data } = await useFetch("/api/users")')).passed).toBe(true);
  });

  it('passes for useQuery with local onError or global PiniaColada/QueryCache onError', async () => {
    expect((await runTemplate(errorStateHandledRule, '<div />', 'const { data } = useQuery({ key: ["u"], query: fn, onError: (e) => {} })')).passed).toBe(true);
    const r = await run(errorStateHandledRule, {
      'src/main.ts': 'app.use(PiniaColada, { plugins: [() => ({ onError: () => {} })] })',
      'src/App.vue': sfc('<div />', 'const { data } = useQuery({ key: ["u"], query: fn })'),
    });
    expect(r.passed).toBe(true);
  });

  it('does not confuse useQueryCache + useMutation onError with a global query error handler', async () => {
    const r = await run(errorStateHandledRule, {
      'src/App.vue': sfc('<div />', 'const qc = useQueryCache()\nconst { mutate } = useMutation({ mutation: m, onError: () => {} })\nconst { data } = useQuery({ key: ["u"], query: fn })'),
    });
    expect(r.passed).toBe(false);
  });
});

describe('STATES_003 empty state for lists (suggestion)', () => {
  it('is n/a for static arrays or literal ranges', async () => {
    expect((await runTemplate(emptyStatePresentRule, '<li v-for="n in 5" :key="n">{{ n }}</li>')).notApplicable).toBe(true);
    expect((await runTemplate(emptyStatePresentRule, '<li v-for="item in items" :key="item">{{ item }}</li>', 'const items = ["a", "b"]')).notApplicable).toBe(true);
  });

  it('passes when guarded by v-if/v-else and suggests otherwise', async () => {
    expect((await runTemplate(emptyStatePresentRule, '<ul><li v-for="u in users" :key="u.id" v-if="users.length">{{ u.name }}</li><UEmpty v-else /></ul>')).passed).toBe(true);
    expect((await runTemplate(emptyStatePresentRule, '<ul><li v-for="u in users" :key="u.id">{{ u.name }}</li></ul>')).passed).toBe(false);
  });
});

describe('STATES_004 async buttons show pending state', () => {
  it('is n/a without async handlers', async () => {
    expect((await runTemplate(pendingUiFeedbackRule, '<UButton @click="open">Open</UButton>', 'function open() {}')).notApplicable).toBe(true);
  });

  it('flags async @click button and UForm async @submit button without pending indicator', async () => {
    expect((await runTemplate(pendingUiFeedbackRule, '<UButton @click="save">Save</UButton>', 'async function save() {}')).passed).toBe(false);
    expect((await runTemplate(pendingUiFeedbackRule, '<UForm @submit="save"><UButton type="submit">Save</UButton></UForm>', 'const save = async () => {}')).passed).toBe(false);
  });

  it.each([
    ['<UButton loading-auto @click="save">Save</UButton>', 'async function save() {}'],
    ['<UButton :loading="pending" @click="save">Save</UButton>', 'async function save() {}'],
    ['<UButton :icon="busy ? \'i-loader\' : \'i-heart\'" @click="save">Save</UButton>', 'async function save() {}'],
    ['<UButton :icon="favoriteBusy ? \'i-lucide-loader-circle\' : \'i-lucide-heart\'" @click="save">Save</UButton>', 'async function save() {}'],
    ['<UForm @submit="save"><UButton type="submit" loading-auto>Save</UButton></UForm>', 'async function save() {}'],
  ])('passes: %s', async (tpl, script) => {
    expect((await runTemplate(pendingUiFeedbackRule, tpl, script)).passed).toBe(true);
  });
});

describe('STATES_005 success feedback after submit (suggestion)', () => {
  it('is n/a without UForm @submit', async () => {
    expect((await runTemplate(successFeedbackPresentRule, '<UForm />')).notApplicable).toBe(true);
  });

  it('passes with toast, redirect, emit, or UAlert and suggests otherwise', async () => {
    expect((await runTemplate(successFeedbackPresentRule, '<UForm @submit="save" />', 'const toast = useToast()')).passed).toBe(true);
    expect((await runTemplate(successFeedbackPresentRule, '<UForm @submit="save" />', 'navigateTo("/done")')).passed).toBe(true);
    expect((await runTemplate(successFeedbackPresentRule, '<UForm @submit="save" />', 'emit("saved")')).passed).toBe(true);
    expect((await runTemplate(successFeedbackPresentRule, '<UForm @submit="save" /><UAlert title="Saved" />')).passed).toBe(true);
    expect((await runTemplate(successFeedbackPresentRule, '<UForm @submit="save" />', 'async function save() { await $fetch("/api") }')).passed).toBe(false);
  });
});
