import { defineConfig } from 'oxfmt'

export default defineConfig({
  printWidth: 100,
  tabWidth: 2,
  useTabs: false,
  semi: false,
  singleQuote: true,
  jsxSingleQuote: false,
  trailingComma: 'all',
  bracketSpacing: true,
  bracketSameLine: false,
  arrowParens: 'always',
  endOfLine: 'lf',
  sortImports: {
    order: 'asc',
    ignoreCase: true,
    newlinesBetween: true,
    internalPattern: ['#/', '@/'],
    groups: [
      'builtin',
      'external',
      ['internal', 'subpath'],
      ['parent', 'sibling', 'index'],
      'style',
      'unknown',
    ],
  },
  sortTailwindcss: {
    stylesheet: './src/styles.css',
    functions: ['cn', 'clsx', 'cva'],
    attributes: ['class', 'className'],
  },
  ignorePatterns: [
    'dist/**',
    'dist-ssr/**',
    '.tanstack/**',
    '.output/**',
    '.nitro/**',
    'src/routeTree.gen.ts',
    'pnpm-lock.yaml',
  ],
})
