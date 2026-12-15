import { readFileSync } from 'node:fs'

import { cloudflare } from '@cloudflare/vite-plugin'
import tailwindcss from '@tailwindcss/vite'
import { devtools } from '@tanstack/devtools-vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import basicSsl from '@vitejs/plugin-basic-ssl'
import viteReact from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const parsedPkg: unknown = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf-8'),
)
const appVersion =
  typeof parsedPkg === 'object' &&
  parsedPkg !== null &&
  'version' in parsedPkg &&
  typeof parsedPkg.version === 'string'
    ? parsedPkg.version
    : '0.0.0'

const config = defineConfig({
  define: {
    'import.meta.env.VITE_APP_VERSION': JSON.stringify(appVersion),
  },
  resolve: { tsconfigPaths: true },
  plugins: [
    basicSsl(),
    devtools(),
    cloudflare({ viteEnvironment: { name: 'ssr' } }),
    tailwindcss(),
    tanstackStart(),
    viteReact(),
  ],
})

export default config
