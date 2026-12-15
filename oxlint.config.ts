import { defineConfig } from 'oxlint'

export default defineConfig({
  plugins: ['eslint', 'typescript', 'unicorn', 'oxc', 'react', 'jsx-a11y', 'import', 'promise'],
  jsPlugins: [
    {
      name: '@tanstack/query',
      specifier: '@tanstack/eslint-plugin-query',
    },
    {
      name: '@tanstack/router',
      specifier: '@tanstack/eslint-plugin-router',
    },
  ],
  categories: {
    correctness: 'error',
    suspicious: 'warn',
  },
  options: {
    typeAware: true,
    reportUnusedDisableDirectives: 'warn',
  },
  env: {
    browser: true,
    es2022: true,
  },
  settings: {
    react: {
      version: '19.2',
      linkComponents: [{ name: 'Link', attribute: 'to' }],
    },
    'jsx-a11y': {
      components: {
        Link: 'a',
        Button: 'button',
        Input: 'input',
        Textarea: 'textarea',
        Label: 'label',
      },
    },
  },
  ignorePatterns: [
    'dist/**',
    'dist-ssr/**',
    '.tanstack/**',
    '.cloudflare/**',
    '.wrangler/**',
    '.output/**',
    '.nitro/**',
    'src/routeTree.gen.ts',
    'node_modules/**',
  ],
  rules: {
    // General & TypeScript best practices
    eqeqeq: ['error', 'always', { null: 'ignore' }],
    'no-console': ['warn', { allow: ['warn', 'error'] }],
    'typescript/consistent-return': 'off',
    'typescript/consistent-type-imports': [
      'error',
      { prefer: 'type-imports', fixStyle: 'separate-type-imports' },
    ],
    'typescript/no-import-type-side-effects': 'error',
    'typescript/no-explicit-any': 'warn',
    'typescript/no-unused-vars': [
      'error',
      {
        argsIgnorePattern: '^_',
        varsIgnorePattern: '^_',
        caughtErrorsIgnorePattern: '^_',
      },
    ],
    'import/no-duplicates': 'error',
    'import/no-cycle': 'warn',

    // React 19 & Hooks best practices
    'react/react-in-jsx-scope': 'off',
    'react/rules-of-hooks': 'error',
    'react/exhaustive-deps': 'warn',
    // Avoid duplicating react/exhaustive-deps diagnostics
    'react/exhaustive-effect-dependencies': 'off',
    'react/memo-dependencies': 'off',
    'react/jsx-key': 'error',
    'react/jsx-no-duplicate-props': 'error',
    'react/jsx-no-target-blank': 'error',
    'react/jsx-no-useless-fragment': 'warn',
    'react/jsx-curly-brace-presence': ['warn', { props: 'never', children: 'never' }],
    'react/jsx-boolean-value': ['warn', 'never'],
    'react/jsx-fragments': ['warn', 'syntax'],
    'react/jsx-pascal-case': 'warn',
    'react/self-closing-comp': 'warn',
    'react/button-has-type': 'warn',
    'react/no-array-index-key': 'warn',
    'react/no-unstable-nested-components': 'error',
    'react/jsx-no-constructed-context-values': 'warn',
    'react/checked-requires-onchange-or-readonly': 'warn',
    'react/no-unknown-property': 'error',
    'react/hook-use-state': 'warn',
    'react/only-export-components': ['warn', { allowConstantExport: true }],

    // Accessibility (with TanStack Router <Link to> & shadcn/ui awareness)
    'jsx-a11y/anchor-is-valid': ['error', { components: ['Link'], specialLink: ['to'] }],
    'jsx-a11y/label-has-associated-control': [
      'error',
      {
        labelComponents: ['Label'],
        controlComponents: ['Input', 'Textarea', 'Select', 'SelectTrigger', 'Slider', 'Switch'],
        assert: 'either',
      },
    ],

    // TanStack Query recommended rules
    '@tanstack/query/exhaustive-deps': 'error',
    '@tanstack/query/no-rest-destructuring': 'warn',
    '@tanstack/query/stable-query-client': 'error',
    '@tanstack/query/no-unstable-deps': 'error',
    '@tanstack/query/infinite-query-property-order': 'error',
    '@tanstack/query/no-void-query-fn': 'error',
    '@tanstack/query/mutation-property-order': 'error',

    // TanStack Router rules
    '@tanstack/router/create-route-property-order': 'warn',
    '@tanstack/router/route-param-names': 'error',
    '@tanstack/router/no-unselected-router-state': 'warn',
  },
  overrides: [
    {
      files: ['src/routes/**/*.{ts,tsx}'],
      rules: {
        // TanStack Router route files export `Route` alongside route components
        'react/only-export-components': 'off',
      },
    },
    {
      files: ['src/components/ui/**/*.{ts,tsx}'],
      rules: {
        // shadcn/ui primitives co-export CVA variants alongside components
        'react/only-export-components': 'off',
      },
    },
    {
      files: ['src/integrations/**/*.{ts,tsx}'],
      rules: {
        // Integration modules export context factories and devtools config alongside providers
        'react/only-export-components': 'off',
      },
    },
    {
      files: ['*.config.{js,ts,mjs,mts}'],
      env: {
        node: true,
      },
    },
  ],
})
