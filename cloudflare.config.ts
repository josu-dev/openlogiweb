import { defineConfig } from 'cf/config'

export default defineConfig({
  worker: {
    name: 'openlogiweb',
    compatibilityDate: '2026-12-08',
    compatibilityFlags: ['nodejs_compat'],
    entrypoint: '@tanstack/react-start/server-entry',
    observability: {
      enabled: true,
    },
    domains: ['openlogiweb.josu.com.ar'],
  },
})
