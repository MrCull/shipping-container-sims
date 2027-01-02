import js from '@eslint/js'
import pluginVue from 'eslint-plugin-vue'
import tseslint from 'typescript-eslint'
import globals from 'globals'

const GOD_MODE_HOTKEY = {
  group: ['**/useGodModeHotkey'],
  message: 'Do not mount useGodModeHotkey in Terminal Twin: it clashes with the D/O shortcuts.',
}
const ENGINE_BARREL_ONLY = {
  group: ['**/engine/**', '!**/engine/index'],
  message: 'Import Terminal Twin engine code only from engine/index.ts (the public API).',
}
const ENGINE_PURITY = [
  { group: ['vue', 'pinia', 'vue-router', 'three', 'three/*'], message: 'The Terminal Twin engine must stay UI-free.' },
  { group: ['node:*', 'fs', 'path', 'url', 'os', 'child_process'], message: 'The Terminal Twin engine must not use Node built-ins.' },
  { group: ['@/*', '**/cli/**'], message: 'The Terminal Twin engine may only import engine/ and scenario/ code.' },
]
// The data half of a terminal (#594) is what headless code reads: every file in terminals/ but the looks, which may use Three.js.
// So a new file is checked from the start; a new scenery file has to be named here.
const TERMINAL_DATA = ['src/sims/terminal-twin/terminals/**/*.ts']
const TERMINAL_LOOKS = ['{looks,pictures,sceneryTypes}', '*/{scenery,landscape,estate,logisticsPark,eastSide,coast,paint,northSide,townscape}'].map((name) => `src/sims/terminal-twin/terminals/${name}.ts`)
const NO_TERMINALS = { group: ['**/terminals/**'], message: 'engine/ and scenario/ know no terminal: terminals/ builds on them.' }
const NO_LOOKS = { group: ['**/looks', '**/pictures', '**/scenery', '**/sceneryTypes', '**/modules/**'], message: 'Terminal data stays free of 3D and browser code. A scenery file is named in TERMINAL_LOOKS (eslint.config.js).' }

export default tseslint.config(
  { ignores: ['dist/**', 'node_modules/**', 'scripts/**', '.claude/**', '.smoke-dist/**', '.smoke-build/**', '.smoke-results/**'] },

  js.configs.recommended,

  ...tseslint.configs.recommended,

  ...pluginVue.configs['flat/recommended'],

  {
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        ...globals.browser,
        // Injected by Vite `define` (vite.config.ts), typed in env.d.ts.
        __BUILD_TIME__: 'readonly',
        __BUILD_COMMIT__: 'readonly',
      },
    },
  },

  {
    files: ['**/*.vue'],
    languageOptions: {
      parserOptions: {
        parser: tseslint.parser,
        extraFileExtensions: ['.vue'],
      },
    },
  },

  {
    files: ['vite.config.ts', 'vite-plugins/**/*.ts', 'vitest.config.ts', 'playwright.config.ts', 'src/**/*.smoke.ts'],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
  },

  // Terminal Twin restricted imports. Flat config replaces a rule's options block by block (the last matching
  // block wins), so every block below lists all the patterns that apply to its files.
  // - Everyone: no useGodModeHotkey (it clashes with the D/O shortcuts).
  // - Everyone outside engine/ and scenario/: import the engine only through engine/index.ts.
  // - engine/, scenario/, worker/, experiment/, study/, external/ and the data half of terminals/: no DOM, Vue, Three.js or Node built-ins.
  // - Imports go one way: engine, scenario, terminals' data, then their looks.
  {
    files: ['src/sims/terminal-twin/**/*.{ts,vue}'],
    rules: { 'no-restricted-imports': ['error', { patterns: [GOD_MODE_HOTKEY, ENGINE_BARREL_ONLY] }] },
  },
  {
    files: ['src/sims/terminal-twin/engine/**/*.ts', 'src/sims/terminal-twin/scenario/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', { patterns: [GOD_MODE_HOTKEY, ...ENGINE_PURITY, NO_TERMINALS] }] },
  },
  {
    files: TERMINAL_DATA,
    ignores: TERMINAL_LOOKS,
    rules: { 'no-restricted-imports': ['error', { patterns: [GOD_MODE_HOTKEY, ...ENGINE_PURITY, NO_LOOKS] }] },
  },
  {
    files: ['src/sims/terminal-twin/worker/**/*.ts', 'src/sims/terminal-twin/experiment/**/*.ts', 'src/sims/terminal-twin/study/**/*.ts', 'src/sims/terminal-twin/external/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', { patterns: [GOD_MODE_HOTKEY, ENGINE_BARREL_ONLY, ...ENGINE_PURITY] }] },
  },
  {
    files: ['src/sims/terminal-twin/engine/**/*.ts', 'src/sims/terminal-twin/scenario/**/*.ts', 'src/sims/terminal-twin/worker/**/*.ts', 'src/sims/terminal-twin/experiment/**/*.ts', 'src/sims/terminal-twin/study/**/*.ts', 'src/sims/terminal-twin/external/**/*.ts', ...TERMINAL_DATA],
    ignores: TERMINAL_LOOKS,
    rules: {
      'no-restricted-globals': ['error', 'window', 'document', 'localStorage', 'process'],
      'no-restricted-properties': ['error', { object: 'Math', property: 'random', message: 'Use EngineContext.random() (seeded).' }],
    },
  },

  // Spawning 'npx'/'npm' by name fails on Windows (no shell, the shims are .cmd files): run Node binaries
  // through process.execPath, e.g. [process.execPath, '--import', 'tsx', entry].
  {
    files: ['**/*.{ts,mjs}'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.name=/^(execFileSync|execFile|spawnSync|spawn)$/][arguments.0.value=/^(npx|npm|pnpm)$/]",
          message: "Do not spawn npx/npm/pnpm by name (ENOENT on Windows). Use process.execPath with the tool's JS entry.",
        },
      ],
    },
  },

  {
    rules: {
      'vue/multi-word-component-names': 'off',
      'vue/block-order': [
        'warn',
        { order: ['script', 'template', 'style'] },
      ],
    },
  },
)
