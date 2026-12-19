import { defineConfig } from 'cf/config'

// https://developers.cloudflare.com/cf/projects/cloudflare-config/
export default defineConfig({
  worker: {
    name: 'web',
    compatibilityDate: '2026-06-30',
    assets: {
      htmlHandling: 'auto-trailing-slash',
      notFoundHandling: '404-page',
    },
  },
})
