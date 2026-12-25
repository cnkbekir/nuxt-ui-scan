import { describe, expect, it } from 'vitest';
import { skeletonOnFetchRule } from '../src/rules/states/skeleton-on-fetch.js';
import { errorStateHandledRule } from '../src/rules/states/error-state-handled.js';
import { emptyStatePresentRule } from '../src/rules/states/empty-state-present.js';
import { pendingUiFeedbackRule } from '../src/rules/states/pending-ui-feedback.js';
import { successFeedbackPresentRule } from '../src/rules/states/success-feedback-present.js';
import { run, runTemplate, sfc } from './helpers.js';

describe('STATES_001 loading state for non-blocking fetches', () => {
  it('ignores lazy data that only feeds the closed ⌘K search modal', async () => {
    const script = "const { data: files } = useLazyAsyncData('search', () => queryCollectionSearchSections('docs'), { server: false })";
    const r = await runTemplate(skeletonOnFetchRule, '<ClientOnly><LazyUContentSearch :files="files" /></ClientOnly>', script);
    expect(r.passed).toBe(true);
    const shown = await runTemplate(skeletonOnFetchRule, '<LazyUContentSearch :files="files" /><p v-for="f in files">{{ f.title }}</p>', script);
    expect(shown.passed).toBe(false);
  });

  it('ignores lazy useAsyncData that only computes in memory', async () => {
    const script = "const { data } = useLazyAsyncData('chart', () => days.map((d) => ({ d, v: random(1, 9) })))";
    expect((await runTemplate(skeletonOnFetchRule, '<Chart :data="data" />', script)).notApplicable).toBe(true);
    const io = "const { data } = useLazyAsyncData('users', () => $fetch('/api/users'))";
    expect((await runTemplate(skeletonOnFetchRule, '<List :data="data" />', io)).passed).toBe(false);
  });

  it('ignores data that is only passed on with provide()', async () => {
    const script = "const { data: shas } = useAsyncData('heads', () => $fetch('/api/heads'))\nprovide('searchShas', shas)\nprovide('shas', shas)";
    expect((await runTemplate(skeletonOnFetchRule, '<Search />', script)).passed).toBe(true);
    const used = await runTemplate(skeletonOnFetchRule, '<p>{{ shas }}</p>', script);
    expect(used.passed).toBe(false);
    const inTemplateLiteral = "const { data } = useLazyFetch('/api/u')\nprovide('users', data)\nconst label = `Total: ${data.value?.length}`";
    expect((await runTemplate(skeletonOnFetchRule, '<p>{{ label }}</p>', inTemplateLiteral)).passed).toBe(false);
    const commented = "const { data } = useLazyFetch('/api/u')\n// provide('users', data)";
    expect((await runTemplate(skeletonOnFetchRule, '<p />', commented)).passed).toBe(false);
  });

  it('passes a lazy fetch whose default is a list of placeholders', async () => {
    const tpl = '<Card v-for="(c, i) in data" :key="i" :city="c" />';
    for (const def of ['() => Array(20).fill(null)', '() => { return range(0, 20, 1).map(_ => null); }', '() => Array.from({ length: 6 }, () => null)', '() => [...Array(4)]', '() => new Array(3).fill({})', '() => (Array(5).fill(null) as Item[])', '() => [...Array(4).fill(null)]', '() => times(6, () => null)', '() => range(8)']) {
      const r = await runTemplate(skeletonOnFetchRule, tpl, `const { data } = useLazyFetch('/api/c', { default: ${def} })`);
      expect(r.passed, def).toBe(true);
    }
    for (const def of ['() => []', '() => Array(n).fill(null)', '() => items.map(x => x)', '() => range(0, count)', '() => range(0, 0)', '() => times(0)', '() => Array(1, 2)']) {
      const r = await runTemplate(skeletonOnFetchRule, tpl, `const { data } = useLazyFetch('/api/c', { default: ${def} })`);
      expect(r.passed, def).toBe(false);
    }
  });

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
  it.each([
    ['<p>{{ page?.title }}</p>', "const { data: page } = await useAsyncData('p', () => queryCollection('docs').path('/').first())"],
    ['<p>{{ page }}</p>', "const { data: page } = await useFetch('/api/p')\nif (!page.value) {\n  throw createError({ statusCode: 404 })\n}"],
    ['<p>{{ data }}</p>', "const { data } = await useAsyncData('chart', async () => dates.map(() => randomInt(1, 9)))"],
    ['<p>{{ data }}</p>', "const { data } = await useAsyncData('s', async () => { const s = []; s.push(new Date().getTime()); return s.sort((a, b) => b - a) })"],
    ['<div v-if="data?.id">{{ data.id }}</div><UError v-else :error="{ statusCode: 404 }" />', "const { data } = await useFetch('/api/chat')"],
    ['<p>{{ faq }}</p>', "const { data: faq } = await useAsyncData('faq', async () => { return await queryCollection('faq').first() as Faq })"],
    ['<p>{{ list }}</p>', "const { data: list } = await useAsyncData('l', () => queryCollection(getDocsCollection(locale.value)).all().then((d) => d.sort(byTitle)))"],
    ['<p>{{ posts }}</p>', "const { data: posts } = await useAsyncData('p', () => queryContent('blog').find())"],
    ['<p>{{ data }}</p>', "const { data } = await useAsyncData('i', async () => { const [a, b] = await Promise.all([queryCollection(c).select('title').all(), en ? [] : queryCollection('docs_en').all()]); return { a, b } })"],
    ['<p>{{ shas }}</p>', "const { data: shas } = useAsyncData('s', () => $fetch('/api/heads').catch(() => null))"],
    ['<p>{{ data }}</p>', "const { data } = await useAsyncData('t', async () => { try { return await $fetch('/api/t') } catch { return [] } })"],
  ])('treats handled or non-failing fetches as fine: %s', async (tpl, script) => {
    expect((await runTemplate(errorStateHandledRule, tpl, script)).passed).toBe(true);
  });

  it.each([
    "const { data } = await useAsyncData('u', () => api.getUsers())",
    "const { data } = await useAsyncData('u', () => UserRepo.all())",
    "const { data } = await useAsyncData('u', async () => { const [a, b] = await Promise.all([queryCollection('docs').all(), $fetch('/api/stars')]); return { a, b } })",
    "const { data } = await useAsyncData('u', () => queryCollection('docs').where('id', '=', getRemoteId()).all())",
    "const { data } = await useAsyncData('u', async () => { const page = await queryCollection('docs').first(); return await $fetch('/api/x', { query: page }) })",
    "const { data } = await useAsyncData('u', async () => { try { JSON.parse(raw) } catch {} return await $fetch('/api/users') })",
    "const { data } = await useAsyncData('u', async () => { try { return await $fetch('/api/users') } catch (e) { throw e } })",
  ])('still flags useAsyncData that may do I/O without reading error: %s', async (script) => {
    expect((await runTemplate(errorStateHandledRule, '<p>{{ data }}</p>', script)).passed).toBe(false);
  });

  it('handles identifiers containing $ in the 404 guard', async () => {
    const script = "const { data: $page } = await useFetch('/api/p')\nif (!$page.value) throw createError({ statusCode: 404 })";
    expect((await runTemplate(errorStateHandledRule, '<p>{{ $page }}</p>', script)).passed).toBe(true);
  });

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
  it('still flags a lookup by a prop, and a written-out list that the file can empty', async () => {
    const lookup = "defineProps<{ categoryId: string }>()\nconst { data } = await useFetch('/api/p')\nconst byCategory = (id) => data.value.filter((p) => p.c === id)";
    expect((await runTemplate(emptyStatePresentRule, '<p v-for="p in byCategory(props.categoryId)">{{ p }}</p>', lookup)).passed).toBe(false);
    const list = '<p v-for="i in items">{{ i }}</p>';
    const items = 'const items = ref([{ id: 1 }])';
    expect((await runTemplate(emptyStatePresentRule, list, `${items}\nconst remove = (i) => items.value?.splice(i, 1)`)).passed).toBe(false);
    expect((await runTemplate(emptyStatePresentRule, `<button @click="items.length = 0" />${list}`, items)).passed).toBe(false);
    expect((await runTemplate(emptyStatePresentRule, `<Sortable v-model='items' />${list}`, items)).passed).toBe(false);
  });

  it('leaves lists the parent owns to the parent: defineModel() and a prop prepared by a helper', async () => {
    expect((await runTemplate(emptyStatePresentRule, '<div v-for="r in rows">{{ r }}</div>', 'const rows = defineModel<Row[]>({ required: true })')).notApplicable).toBe(true);
    const helper = '<p v-for="p in mergeParts(message.parts)">{{ p }}</p>';
    expect((await runTemplate(emptyStatePresentRule, helper, 'defineProps<{ message: Message }>()')).notApplicable).toBe(true);
    expect((await runTemplate(emptyStatePresentRule, helper, "const { data: message } = await useFetch('/api/m')")).passed).toBe(false);
  });

  it.each([
    ['<div v-for="m in months">{{ m }}</div>', 'const months = Array.from({ length: 12 }, (_, i) => i)'],
    ['<span v-for="i in totalDots" />', 'const totalDots = size * size'],
    ['<div v-for="s in SKEL"><USkeleton v-for="i in s.rows" /></div>', 'const SKEL = loading ? ROWS : []'],
    ['<div v-for="s in sections"><p v-for="f in s.fields">{{ f }}</p></div>', 'const sections = [{ fields: [] }]'],
    ['<li v-for="o in orders">{{ o.id }}</li>', 'const props = defineProps<{ orders: Order[] }>()'],
    ['<p v-for="e in errors" role="alert">{{ e }}</p>', 'const errors = ref<string[]>([])'],
    ['<div aria-hidden="true"><span v-for="s in stars" /></div>', 'const stars = ref(makeStars())'],
  ])('skips fixed, nested, prop-fed and decorative lists: %s', async (tpl, script) => {
    expect((await runTemplate(emptyStatePresentRule, tpl, script)).passed).toBe(true);
  });

  it.each([
    'const items = computed(() => data.value ? data.value.results : [])',
    'const items = computed(() => Object.values(records.value))',
  ])('still suggests an empty state for derived data lists: %s', async (script) => {
    expect((await runTemplate(emptyStatePresentRule, '<li v-for="item in items">{{ item }}</li>', script)).passed).toBe(false);
  });

  it('is n/a for static arrays or literal ranges', async () => {
    expect((await runTemplate(emptyStatePresentRule, '<li v-for="n in 5" :key="n">{{ n }}</li>')).notApplicable).toBe(true);
    expect((await runTemplate(emptyStatePresentRule, '<li v-for="item in items" :key="item">{{ item }}</li>', 'const items = ["a", "b"]')).notApplicable).toBe(true);
  });

  it('treats imported SCREAMING_CASE constants and range() counts as fixed', async () => {
    for (const tpl of [
      '<li v-for="n in NAVIGATION_ITEMS" :key="n.to">{{ n.label }}</li>',
      '<li v-for="i in range(0, 3)" :key="i" />',
      '<li v-for="i in range(0, MAX_STARS).map((n) => n)" :key="i" />',
    ]) {
      expect((await runTemplate(emptyStatePresentRule, tpl, "import { NAVIGATION_ITEMS } from '~/constants'")).notApplicable, tpl).toBe(true);
    }
    for (const tpl of ['<li v-for="p in fetchPage(1)" :key="p.id" />', '<li v-for="p in Products" :key="p.id" />']) {
      expect((await runTemplate(emptyStatePresentRule, tpl)).passed, tpl).toBe(false);
    }
    expect((await runTemplate(emptyStatePresentRule, '<li v-for="i in range(1, 10).filter(isOpen)" :key="i" />')).passed).toBe(false);
    const local = "const { data: USERS } = await useFetch('/api/users')";
    expect((await runTemplate(emptyStatePresentRule, '<li v-for="u in USERS" :key="u.id" />', local)).passed).toBe(false);
  });

  it.each([
    ['<template v-for="(_, name) in $slots" #[name]="p"><slot :name="name" v-bind="p" /></template>', ''],
    ['<template v-for="name in Object.keys($slots)" #[name]><slot :name="name" /></template>', ''],
    [`<span v-for="(c, i) in text.split('')" :key="i">{{ c }}</span>`, ''],
    ['<span v-for="(w, i) in words" :key="i">{{ w }}</span>', "const words = computed(() => title.value.split(' '))"],
    ['<li v-for="i in items">{{ i.label }}</li>', "const items = computed(() => [{ to: '/a' }, { to: '/b' }].map((i) => ({ ...i, active: route.path === i.to })))"],
    ['<li v-for="w in weights">{{ w }}</li>', 'const weights = WEIGHT_STEPS.map((s) => ({ label: s }))'],
    ['<UCard v-for="f in features" :title="f.title" />', "const features = ref([{ title: 'Fast' }, { title: 'Small' }])"],
    ['<UCard v-for="m in members" :title="m.name" />', 'const members = reactive<Member[]>(TEAM_MEMBERS)'],
    ['<p v-for="s in stats">{{ s.value }}</p>', "const stats = ref([{ value: '—' }])\nasync function load() { stats.value = [{ value: await count() }] }"],
  ])('skips slots, split text and lists written in the code: %s', async (tpl, script) => {
    expect((await runTemplate(emptyStatePresentRule, tpl, script)).notApplicable).toBe(true);
  });

  it.each([
    ['<li v-for="t in todos">{{ t }}</li>', "const todos = ref(['a'])\nfunction remove(i) { todos.value.splice(i, 1) }"],
    ['<li v-for="t in todos">{{ t }}</li>', "const todos = ref(['a'])\nasync function load() { todos.value = await $fetch('/api/todos') }"],
    ['<li v-for="t in todos" @click="todos.splice(0, 1)">{{ t }}</li>', "const todos = ref(['a'])"],
    ['<UInputTags v-model="tags" /><UBadge v-for="t in tags" :label="t" />', "const tags = ref(['a'])"],
    ['<li v-for="t in todos">{{ t }}</li>', 'const todos = ref([])'],
    ['<li v-for="t in todos">{{ t }}</li>', 'const todos = ref([...saved])'],
    ['<li v-for="i in items">{{ i }}</li>', "const items = computed(() => [{ n: a.value }, { n: b.value }].filter((i) => i.n))"],
    ['<li v-for="i in items">{{ i }}</li>', 'const items = computed(() => users.value.map((u) => u.name))'],
  ])('still suggests an empty state when such a list can become empty: %s', async (tpl, script) => {
    expect((await runTemplate(emptyStatePresentRule, tpl, script)).passed).toBe(false);
  });

  it('passes when guarded by v-if/v-else and suggests otherwise', async () => {
    expect((await runTemplate(emptyStatePresentRule, '<ul><li v-for="u in users" :key="u.id" v-if="users.length">{{ u.name }}</li><UEmpty v-else /></ul>')).passed).toBe(true);
    expect((await runTemplate(emptyStatePresentRule, '<ul><li v-for="u in users" :key="u.id">{{ u.name }}</li></ul>')).passed).toBe(false);
  });
});

describe('STATES_001 skeleton in the same component', () => {
  it('is not satisfied by a server-only await or a Promise.all() that stays in the file', async () => {
    const start = "const req = useAsyncData('u', () => $fetch('/api/u'))\n";
    expect((await runTemplate(skeletonOnFetchRule, '<p>{{ req.data }}</p>', `${start}if (import.meta.server) await req`)).passed).toBe(false);
    expect((await runTemplate(skeletonOnFetchRule, '<p>{{ req.data }}</p>', `${start}const sync = (all) => (all ? refresh() : Promise.all([req]))`)).passed).toBe(false);
  });

  it('counts a fetch that setup awaits further down as blocking, but not an await in a handler', async () => {
    const start = "const request = useAsyncData('totp', () => status())\n";
    expect((await runTemplate(skeletonOnFetchRule, '<p>{{ request.data }}</p>', `${start}await request`)).notApplicable).toBe(true);
    expect((await runTemplate(skeletonOnFetchRule, '<p>{{ request.data }}</p>', `${start}async function reload() { await request }`)).passed).toBe(false);
  });

  it('hands responsibility to the caller when the request is returned in a Promise.all()', async () => {
    const use = (ready: string) => ({
      'composables/usePosts.ts': `export function usePosts() { const times = useFetch('/api/times'); const x = computed(() => times.data.value); return { x, ready: ${ready} } }`,
    });
    expect((await run(skeletonOnFetchRule, use('Promise.all([load(), times])'), 'nuxt')).passed).toBe(true);
    expect((await run(skeletonOnFetchRule, use('Promise.all([load(), other])'), 'nuxt')).passed).toBe(false);
  });

  it('accepts a component that renders <USkeleton> while its data is empty', async () => {
    const script = "const { data } = await useLazyAsyncData('icons', () => $fetch('/api/icons'))";
    const tpl = '<div v-if="!data?.length"><USkeleton v-for="i in 12" :key="i" class="h-12" /></div><Icon v-for="i in data" :key="i.id" />';
    expect((await runTemplate(skeletonOnFetchRule, tpl, script)).passed).toBe(true);
    expect((await runTemplate(skeletonOnFetchRule, '<Icon v-for="i in data" :key="i.id" />', script)).passed).toBe(false);
  });

  it("does not credit a skeleton that belongs to another fetch's status", async () => {
    const script = "const { data: user, status: userStatus } = useLazyFetch('/api/user')\nconst { data: feed } = useLazyFetch('/api/feed')";
    const tpl = '<USkeleton v-if="userStatus === \'pending\'" class="h-8" /><div v-else>{{ user }}</div><FeedList :items="feed" />';
    const r = await runTemplate(skeletonOnFetchRule, tpl, script);
    expect(r.violations).toHaveLength(1);
    expect(r.violations[0].evidence).toContain('/api/feed');
  });
});

describe('STATES_004 async buttons show pending state', () => {
  it('is n/a without async handlers', async () => {
    expect((await runTemplate(pendingUiFeedbackRule, '<UButton @click="open">Open</UButton>', 'function open() {}')).notApplicable).toBe(true);
  });

  it('flags async @click button and UForm async @submit button without pending indicator', async () => {
    expect((await runTemplate(pendingUiFeedbackRule, '<UButton @click="save">Save</UButton>', 'async function save() { await api() }')).passed).toBe(false);
    expect((await runTemplate(pendingUiFeedbackRule, '<UForm @submit="save"><UButton type="submit">Save</UButton></UForm>', 'const save = async () => { await api() }')).passed).toBe(false);
  });

  it('accepts custom slot content that switches on a pending flag', async () => {
    const tpl = `<UButton @click="runFn"><template #leading>
  <UIcon v-if="state === 'idle'" :name="icon" />
  <UIcon v-else-if="state === 'pending'" name="i-lucide-loader-circle" class="animate-spin" />
</template></UButton>`;
    expect((await runTemplate(pendingUiFeedbackRule, tpl, 'async function runFn() { await api() }')).passed).toBe(true);
    const unrelated = '<UButton @click="runFn"><UIcon v-if="open" name="i-x" /></UButton>';
    expect((await runTemplate(pendingUiFeedbackRule, unrelated, 'async function runFn() { await api() }')).passed).toBe(false);
    // A pending badge elsewhere in the form is not the submit button's indicator.
    const form = `<UForm :state="state" @submit="saveOrder">
  <UBadge v-if="order.status === 'pending'" label="Pending" />
  <UButton type="submit">Save</UButton>
</UForm>`;
    expect((await runTemplate(pendingUiFeedbackRule, form, 'async function saveOrder() { await api() }')).passed).toBe(false);
  });

  it('accepts :aria-busy and a sending flag, and treats a copyToClipboard helper as instant', async () => {
    const busy = `<UButton :aria-busy="sending" :aria-disabled="locked" @click="resend">Resend</UButton>`;
    expect((await runTemplate(pendingUiFeedbackRule, busy, 'async function resend() { await api() }')).passed).toBe(true);
    const icon = `<UButton :ui="{ leadingIcon: sending ? 'animate-spin' : '' }" @click="resend">Resend</UButton>`;
    expect((await runTemplate(pendingUiFeedbackRule, icon, 'async function resend() { await api() }')).passed).toBe(true);
    const copy = 'async function handleCopy() { const ok = await copyToClipboard(key.value); if (ok) copied.value = true }';
    expect((await runTemplate(pendingUiFeedbackRule, '<UButton @click="handleCopy">Copy</UButton>', copy)).notApplicable).toBe(true);
  });

  it('ignores async handlers that never await (they resolve in the same tick)', async () => {
    const r = await runTemplate(
      pendingUiFeedbackRule,
      '<UForm @submit="onSubmit"><UButton type="submit">Save</UButton></UForm>',
      'async function onSubmit() { toast.add({ title: "ok" }); [1].map((x) => { return x }) }'
    );
    expect(r.notApplicable).toBe(true);
  });

  it.each([
    'async function go() { editing.value = true; await nextTick(); input.value.focus() }',
    'async function go() { const modal = overlay.create(Confirm).open(); const ok = await modal.result; if (ok) done.value = true }',
    'async function go() { await clipboard.copy(url); copied.value = true }',
    'async function go() { await navigator.clipboard.writeText(url) }',
    'async function go() { if (!user.value) { await navigateTo("/login"); return } const r = await createModal.open({ mode: "create" }).result }',
    'async function go() { await router.push({ name: "repo" }) }',
    'async function go() { const transition = document.startViewTransition(swap); await transition.finished }',
  ])('ignores handlers that only await a tick, an overlay answer, the clipboard, a route change or a view transition: %s', async (script) => {
    expect((await runTemplate(pendingUiFeedbackRule, '<UButton @click="go">Go</UButton>', script)).notApplicable).toBe(true);
  });

  it.each([
    'async function go() { await job.result }',
    'async function go() { await storage.copy(src, dst) }',
    'async function go() { await navigateTo("/done"); await api.save() }',
    'async function go() { await upload.finished }',
    'async function go() { await api.confirmPayment(orderId).result }',
  ])('still flags awaits that only look instant: %s', async (script) => {
    expect((await runTemplate(pendingUiFeedbackRule, '<UButton @click="go">Go</UButton>', script)).passed).toBe(false);
  });

  it('still flags a handler that awaits real work after a tick', async () => {
    const r = await runTemplate(pendingUiFeedbackRule, '<UButton @click="go">Go</UButton>', 'async function go() { await nextTick(); await api.save() }');
    expect(r.passed).toBe(false);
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
  it.each(['hasUnsavedChanges', 'isUnsaved', 'consent', 'present'])('does not read %s.value = true as success', async (name) => {
    const script = `async function save() { await $fetch("/api"); }\nfunction touch() { ${name}.value = true }`;
    expect((await runTemplate(successFeedbackPresentRule, '<UForm @submit="save" />', script)).passed).toBe(false);
  });

  it('accepts a form that emits to its parent or switches to a done state', async () => {
    const save = 'async function save() { await $fetch("/api") }';
    expect((await runTemplate(successFeedbackPresentRule, `<UForm @submit="emits('submit', $event)" />`)).passed).toBe(true);
    expect((await runTemplate(successFeedbackPresentRule, '<UForm @submit="save" />', "const emits = defineEmits(['done'])\nfunction save() { emits('done') }")).passed).toBe(true);
    expect((await runTemplate(successFeedbackPresentRule, '<UForm @submit="save" />', `${save}\nasync function go() { await save(); sent.value = true }`)).passed).toBe(true);
    expect((await runTemplate(successFeedbackPresentRule, '<UForm @submit="save" />', `const loading = ref(false)\nloading.value = true\n${save}`)).passed).toBe(false);
  });

  it('treats redirecting auth calls as feedback', async () => {
    const r = await runTemplate(successFeedbackPresentRule, '<UForm @submit="onSubmit" />', 'async function onSubmit() { await login({ returnTo: "/" }) }');
    expect(r.passed).toBe(true);
  });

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
