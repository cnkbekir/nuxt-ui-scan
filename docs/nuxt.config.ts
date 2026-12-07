const siteUrl = (process.env.NUXT_PUBLIC_SITE_URL || 'https://cnkbekir.github.io/nuxt-ui-scan').replace(/\/$/, '')

export default defineNuxtConfig({
  modules: ['@nuxt/ui'],
  css: ['~/assets/css/main.css'],
  compatibilityDate: '2026-12-01',
  devtools: { enabled: false },
  icon: {
    clientBundle: { scan: true },
  },
  runtimeConfig: {
    public: { siteUrl },
  },
  app: {
    head: {
      htmlAttrs: { lang: 'en' },
      link: [{ rel: 'icon', type: 'image/svg+xml', href: `${process.env.NUXT_APP_BASE_URL || '/'}favicon.svg` }],
      meta: [{ name: 'theme-color', content: '#00dc82' }],
    },
  },
  nitro: {
    prerender: {
      crawlLinks: true,
      routes: ['/', '/rules'],
    },
  },
})
