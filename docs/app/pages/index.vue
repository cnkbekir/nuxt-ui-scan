<script setup lang="ts">
const title = 'nuxt-ui-scan: UI/UX audit CLI for Nuxt UI & Vue'
const description = 'Scan your Nuxt UI or Vue app in seconds. 39 deterministic rules for accessibility, forms, loading states and production readiness, a 0–100 score, safe auto-fixes and AI-ready fix prompts.'

useSeoMeta({ title, description, ogTitle: title, ogDescription: description, twitterTitle: title, twitterDescription: description })

const { siteUrl } = useRuntimeConfig().public
useHead({
  script: [{
    type: 'application/ld+json',
    innerHTML: JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      'name': 'nuxt-ui-scan',
      'applicationCategory': 'DeveloperApplication',
      'operatingSystem': 'macOS, Linux, Windows (Node.js 18+)',
      'description': description,
      'url': siteUrl,
      'downloadUrl': 'https://www.npmjs.com/package/nuxt-ui-scan',
      'license': 'https://opensource.org/licenses/MIT',
      'offers': { '@type': 'Offer', 'price': '0', 'priceCurrency': 'USD' },
    }),
  }],
})

const features = [
  { title: 'Real AST analysis', description: 'Vue templates parsed with @vue/compiler-dom and scripts with @babel/parser. No regex guessing.', icon: 'i-lucide-binary' },
  { title: '0–100 score with grades', description: 'Category-weighted score (A–F). Rules that do not apply to your app are left out of the math.', icon: 'i-lucide-gauge' },
  { title: 'Safe auto-fix', description: '--fix rewrites v-model:open, semantic colors, input types and stray console calls. Preview with --dry-run.', icon: 'i-lucide-wand-sparkles' },
  { title: 'AI remediation prompts', description: '--prompt prints a Markdown plan you can paste into Claude Code, Cursor or Copilot.', icon: 'i-lucide-bot' },
  { title: 'Nuxt module and ESLint', description: "Add 'nuxt-ui-scan' to your Nuxt modules to see findings in the dev server terminal as you save, and in the editor through ESLint.", icon: 'i-lucide-plug' },
  { title: 'CI ready', description: '--json output and --fail-under <score> exit codes for GitHub Actions or any pipeline.', icon: 'i-lucide-git-pull-request' },
  { title: 'Nuxt and Vue SPA', description: 'Detects Nuxt vs. Vite SPA automatically and skips rules that do not fit your framework.', icon: 'i-lucide-boxes' },
]

const ruleCount = allRules.length
const counts = Object.fromEntries(categories.map(c => [c.key, allRules.filter(r => r.category === c.key).length]))
</script>

<template>
  <div>
    <UPageHero
      title="Audit the UI/UX of your Nuxt UI app in one command"
      :description="`nuxt-ui-scan runs ${ruleCount} deterministic static checks on Nuxt and Vue projects that use Nuxt UI, and gives you a 0–100 score with fixes you can apply.`"
      :links="[
        { label: 'Browse the rules', to: '/rules', icon: 'i-lucide-list-checks', size: 'xl' },
        { label: 'Star on GitHub', to: 'https://github.com/cnkbekir/nuxt-ui-scan', target: '_blank', icon: 'i-simple-icons-github', color: 'neutral', variant: 'subtle', size: 'xl' },
      ]"
    >
      <figure class="mx-auto w-full max-w-xl">
        <div class="rounded-lg bg-inverted p-4 font-mono text-sm text-inverted shadow-lg">
        <p><span class="text-primary select-none">$ </span>npx nuxt-ui-scan</p>
        <p class="mt-2 opacity-70">
          Foundation 18/20 · Forms 12/15 · States 14/20
        </p>
        <p class="opacity-70">
          Accessibility 21/25 · Interaction 9/10 · Production 8/10
        </p>
        <p class="mt-2">
          Score <span class="font-bold text-primary">82/100</span> · Grade B
          </p>
        </div>
        <figcaption class="mt-2 text-center text-xs text-muted">
          Example output (abridged)
        </figcaption>
      </figure>
    </UPageHero>

    <UPageSection title="What it gives you" description="Everything runs locally against your source code. No browser, no account, no network calls.">
      <UPageGrid>
        <UPageCard v-for="f in features" :key="f.title" v-bind="f" />
      </UPageGrid>
    </UPageSection>

    <UPageSection title="Six audit categories" description="Each category has a fixed weight. Only scored checks count; suggestions are shown but never lower your score.">
      <UPageGrid>
        <UPageCard
          v-for="c in categories"
          :key="c.key"
          :title="`${c.label} · ${c.points} pts`"
          :description="`${counts[c.key]} rules. ${c.blurb}`"
          :icon="c.icon"
          :to="`/rules#${c.key}`"
        />
      </UPageGrid>
    </UPageSection>

    <UPageSection title="Quick start">
      <div class="grid gap-4 md:grid-cols-2">
        <UCard>
          <h3 class="mb-2 font-semibold">
            Run it once
          </h3>
          <pre class="overflow-x-auto rounded-md bg-elevated p-3 text-sm"><code>npx nuxt-ui-scan
npx nuxt-ui-scan --fix --dry-run
npx nuxt-ui-scan --prompt</code></pre>
        </UCard>
        <UCard>
          <h3 class="mb-2 font-semibold">
            Gate your CI
          </h3>
          <pre class="overflow-x-auto rounded-md bg-elevated p-3 text-sm"><code>pnpm add -D nuxt-ui-scan
npx nuxt-ui-scan --fail-under 80
npx nuxt-ui-scan --json &gt; audit.json</code></pre>
        </UCard>
      </div>
    </UPageSection>
  </div>
</template>
