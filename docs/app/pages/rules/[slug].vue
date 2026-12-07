<script setup lang="ts">
const route = useRoute()
const rule = allRules.find(r => r.slug === route.params.slug)

if (!rule) {
  throw createError({ statusCode: 404, statusMessage: 'Rule not found', fatal: true })
}

const note = ruleNotes[rule.id] ?? {}
const index = allRules.indexOf(rule)
const prev = allRules[index - 1]
const next = allRules[index + 1]

const title = `${rule.id}: ${rule.name} | nuxt-ui-scan`
// Keep whole sentences, at most ~230 characters, so search snippets don't cut mid-word.
const sentences = `${rule.description} ${note.why ?? `A ${categoryLabel(rule.category).toLowerCase()} ${rule.kind} in nuxt-ui-scan for Nuxt UI and Vue projects.`}`
  .match(/[^.!?]+[.!?]+/g) ?? [rule.description]
let description = ''
for (const s of sentences) {
  if (description && (description + s).length > 230) break
  description += s
}
description = description.trim()

useSeoMeta({ title, description, ogTitle: title, ogDescription: description })

const { siteUrl } = useRuntimeConfig().public
useHead({ link: [{ rel: 'alternate', type: 'text/markdown', href: `${siteUrl}/rules/${rule.slug}.md` }] })
</script>

<template>
  <UContainer v-if="rule" class="max-w-3xl py-12">
    <UBreadcrumb
      :items="[
        { label: 'Home', to: '/' },
        { label: 'Rules', to: '/rules' },
        { label: categoryLabel(rule.category), to: `/rules#${rule.category}` },
        { label: rule.id },
      ]"
    />

    <h1 class="mt-6 text-3xl font-bold sm:text-4xl">
      {{ rule.name }}
    </h1>

    <div class="mt-4 flex flex-wrap gap-2">
      <UBadge color="neutral" variant="outline" class="font-mono">
        {{ rule.id }}
      </UBadge>
      <UBadge :color="rule.kind === 'check' ? 'primary' : 'info'" variant="subtle">
        {{ rule.kind === 'check' ? `Scored check · weight ${rule.weight}` : 'Suggestion (not scored)' }}
      </UBadge>
      <UBadge color="neutral" variant="subtle">
        {{ categoryLabel(rule.category) }}
      </UBadge>
      <UBadge color="neutral" variant="subtle">
        {{ frameworkLabel(rule.framework) }}
      </UBadge>
    </div>

    <p class="mt-6 text-lg">
      {{ rule.description }}
    </p>

    <section v-if="note.why" class="mt-8">
      <h2 class="text-xl font-semibold">
        Why it matters
      </h2>
      <p class="mt-2 text-muted">
        {{ note.why }}
      </p>
    </section>

    <section v-if="note.detects" class="mt-8">
      <h2 class="text-xl font-semibold">
        What it detects
      </h2>
      <p class="mt-2 text-muted">
        {{ note.detects }}
      </p>
    </section>

    <section v-if="note.bad || note.good" class="mt-8 grid gap-4 md:grid-cols-2">
      <div v-if="note.bad">
        <h2 class="mb-2 flex items-center gap-2 font-semibold">
          <UIcon name="i-lucide-circle-x" class="text-error" /> Flagged
        </h2>
        <pre class="overflow-x-auto rounded-md bg-elevated p-3 text-sm"><code>{{ note.bad }}</code></pre>
      </div>
      <div v-if="note.good">
        <h2 class="mb-2 flex items-center gap-2 font-semibold">
          <UIcon name="i-lucide-circle-check" class="text-success" /> Passes
        </h2>
        <pre class="overflow-x-auto rounded-md bg-elevated p-3 text-sm"><code>{{ note.good }}</code></pre>
      </div>
    </section>

    <section class="mt-8">
      <h2 class="text-xl font-semibold">
        Ignore this rule
      </h2>
      <pre class="mt-2 overflow-x-auto rounded-md bg-elevated p-3 text-sm"><code>npx nuxt-ui-scan --ignore {{ rule.id }}

# or in .scanrc.json
{ "ignoreRules": ["{{ rule.id }}"] }</code></pre>
    </section>

    <div class="mt-12 flex justify-between gap-4">
      <UButton v-if="prev" :to="`/rules/${prev.slug}`" icon="i-lucide-arrow-left" color="neutral" variant="ghost">
        {{ prev.name }}
      </UButton>
      <span v-else />
      <UButton v-if="next" :to="`/rules/${next.slug}`" trailing-icon="i-lucide-arrow-right" color="neutral" variant="ghost">
        {{ next.name }}
      </UButton>
    </div>
  </UContainer>
</template>
