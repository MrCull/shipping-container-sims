import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import { seoPages } from './vite-plugins/seoPages.ts'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'

/** Short commit hash for the main-menu build stamp; "" when git is unavailable (the stamp then shows time only). */
function shortCommit(): string {
  try {
    const out = execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
    if (/^[0-9a-f]{7,40}$/.test(out)) return out
  } catch {
    // no git binary or not a checkout: fall through to CI env
  }
  const sha = process.env.GITHUB_SHA ?? ''
  return /^[0-9a-f]{7,40}$/.test(sha) ? sha.slice(0, 7) : ''
}

/** index.html's Google tag: the gtag.js loader and its inline config script. */
const GOOGLE_TAG = /\s*<!-- Google tag \(gtag\.js\) -->\s*<script async src="https:\/\/www\.googletagmanager\.com[^"]*"><\/script>\s*<script>[\s\S]*?<\/script>/

/**
 * Drops the Google tag from index.html in the smoke build (`--mode smoke`) and on the dev server, so test runs and
 * local work send nothing to Google Analytics, and a sandbox proxy that refuses googletagmanager.com cannot fail a
 * smoke test's console-error check. The production build keeps it; `src/utils/analytics.ts` copes with no `gtag`.
 */
function dropGoogleTag(mode: string): Plugin {
  return {
    name: 'drop-google-tag',
    transformIndexHtml(html, ctx) {
      if (mode !== 'smoke' && !ctx.server) return html
      const out = html.replace(GOOGLE_TAG, '')
      if (out === html) throw new Error('drop-google-tag: no Google tag found in index.html; update GOOGLE_TAG in vite.config.ts')
      return out
    },
  }
}

/**
 * Paths the dev server never watches: other agents' worktrees under this checkout and the build and test output
 * folders, so a build in another worktree does not reload a running game (Yardshift round 9). The worktrees pattern
 * is anchored at this config's folder: a dev server running inside a worktree still watches its own files. It is
 * written with forward slashes: a Windows backslash in a glob is an escape, so the pattern would match nothing.
 */
export const DEV_WATCH_IGNORED = [
  `${fileURLToPath(new URL('./.claude/worktrees', import.meta.url)).replaceAll('\\', '/')}/**`,
  '**/.smoke-dist/**',
  '**/.smoke-build/**',
  '**/.smoke-results/**',
  '**/.screenshots/**',
  '**/dist/**',
]

export default defineConfig(({ mode }) => ({
  define: {
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
    __BUILD_COMMIT__: JSON.stringify(shortCommit()),
  },
  plugins: [vue(), dropGoogleTag(mode), seoPages()],
  server: {
    watch: { ignored: DEV_WATCH_IGNORED },
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  // ES-module workers (Terminal Twin's engine worker); the default iife breaks if a worker code-splits.
  worker: {
    format: 'es',
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) {
            return 'three'
          }
        },
      },
    },
  },
}))
