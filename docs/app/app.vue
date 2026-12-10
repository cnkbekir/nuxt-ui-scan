<script setup lang="ts">
const { siteUrl } = useRuntimeConfig().public
const route = useRoute()

useHead({
  meta: [
    { name: 'google-site-verification', content: 'L2AZetKHQ0EYAq3Ln0QG2zZyrwHv274RZqLdRvgmUlw' },
  ],
  link: [
    { rel: 'canonical', href: () => `${siteUrl}${route.path === '/' ? '/' : route.path.replace(/\/$/, '')}` },
    { rel: 'alternate', type: 'text/plain', title: 'LLM-friendly docs', href: `${siteUrl}/llms.txt` },
  ],
})

useSeoMeta({
  ogSiteName: 'nuxt-ui-scan',
  ogType: 'website',
  twitterCard: 'summary',
})

const links = [
  { label: 'Rules', to: '/rules', icon: 'i-lucide-list-checks' },
  { label: 'npm', to: 'https://www.npmjs.com/package/nuxt-ui-scan', target: '_blank', icon: 'i-simple-icons-npm' },
]
</script>

<template>
  <UApp>
    <a
      href="#main"
      class="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-default focus:px-3 focus:py-2"
    >Skip to content</a>

    <UHeader title="nuxt-ui-scan" to="/">
      <template #title>
        <span class="flex items-center gap-2 font-semibold">
          <UIcon name="i-lucide-scan-search" class="size-5 text-primary" />
          nuxt-ui-scan
        </span>
      </template>

      <UNavigationMenu :items="links" variant="link" />

      <template #right>
        <UColorModeButton />
        <UButton
          to="https://github.com/cnkbekir/nuxt-ui-scan"
          target="_blank"
          icon="i-simple-icons-github"
          color="neutral"
          variant="ghost"
          aria-label="nuxt-ui-scan on GitHub"
        />
      </template>

      <template #body>
        <UNavigationMenu :items="links" orientation="vertical" />
      </template>
    </UHeader>

    <UMain id="main">
      <NuxtPage />
    </UMain>

    <UFooter>
      <template #left>
        <p class="text-sm text-muted">
          MIT licensed · Static UI/UX audits for Nuxt UI &amp; Vue
        </p>
      </template>
      <template #right>
        <UButton
          to="https://github.com/cnkbekir/nuxt-ui-scan"
          target="_blank"
          icon="i-simple-icons-github"
          color="neutral"
          variant="ghost"
          aria-label="GitHub repository"
        />
      </template>
    </UFooter>
  </UApp>
</template>
