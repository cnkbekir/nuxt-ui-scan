<script setup lang="ts">
import type { NuxtError } from '#app'

defineProps<{ error: NuxtError }>()

useSeoMeta({ title: 'Page not found | nuxt-ui-scan', robots: 'noindex' })
</script>

<template>
  <UApp>
    <UError :error="error" :clear="{ label: 'Back to home', to: '/' }" />
  </UApp>
</template>
