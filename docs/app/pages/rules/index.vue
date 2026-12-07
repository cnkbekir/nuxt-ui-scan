<script setup lang="ts">
const title = `All ${allRules.length} nuxt-ui-scan audit rules`
const description = 'Every UI/UX, accessibility, forms, states and production rule nuxt-ui-scan checks in Nuxt UI and Vue projects, with what each one detects and how to fix it.'

useSeoMeta({ title, description, ogTitle: title, ogDescription: description })

const grouped = categories.map(c => ({ ...c, rules: allRules.filter(r => r.category === c.key) }))
</script>

<template>
  <UContainer class="py-12">
    <h1 class="text-3xl font-bold sm:text-4xl">
      Audit rules
    </h1>
    <p class="mt-3 max-w-2xl text-muted">
      {{ allRules.length }} deterministic rules. <strong>Checks</strong> are scored defects;
      <strong>suggestions</strong> are UX recommendations that never lower your score.
    </p>

    <section v-for="group in grouped" :id="group.key" :key="group.key" class="mt-12 scroll-mt-24">
      <h2 class="flex items-center gap-2 text-2xl font-semibold">
        <UIcon :name="group.icon" class="size-6 text-primary" />
        {{ group.label }}
        <span class="text-base font-normal text-muted">· {{ group.points }} pts</span>
      </h2>
      <p class="mt-1 text-muted">
        {{ group.blurb }}
      </p>

      <div class="mt-4 grid gap-3 md:grid-cols-2">
        <UPageCard
          v-for="rule in group.rules"
          :key="rule.id"
          :to="`/rules/${rule.slug}`"
          :title="rule.name"
          :description="rule.description"
        >
          <template #leading>
            <div class="flex flex-wrap items-center gap-2">
              <UBadge color="neutral" variant="outline" class="font-mono">
                {{ rule.id }}
              </UBadge>
              <UBadge :color="rule.kind === 'check' ? 'primary' : 'info'" variant="subtle">
                {{ rule.kind }}
              </UBadge>
              <UBadge v-if="rule.framework !== 'all'" color="warning" variant="subtle">
                {{ frameworkLabel(rule.framework) }}
              </UBadge>
            </div>
          </template>
        </UPageCard>
      </div>
    </section>
  </UContainer>
</template>
