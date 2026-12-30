/** The Vite server and the browser that `tt:looks`, `tt:window` and `tt:frame-bench` share. */
import { chromium, type Browser, type Page } from '@playwright/test'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { join } from 'node:path'

export interface ViteServer {
  base: string
  /** Resolves when the server has ended, so its folder can go. */
  stop: () => Promise<void>
}

/** Vite on a free port: the dev server, or `preview` of the production build in `cwd`. */
export async function startVite(command: 'dev' | 'preview' = 'dev', cwd = process.cwd()): Promise<ViteServer> {
  const port = await new Promise<number>((resolve, reject) => {
    const srv = createServer()
    srv.once('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const { port: free } = srv.address() as AddressInfo
      srv.close(() => resolve(free))
    })
  })
  const vite = spawn(process.execPath, [join(cwd, 'node_modules', 'vite', 'bin', 'vite.js'), command, '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { stdio: 'ignore', cwd })
  const base = `http://127.0.0.1:${port}`
  const ended = new Promise<void>((resolve) => vite.once('exit', () => resolve()))
  const stop = (): Promise<void> => {
    vite.kill('SIGTERM')
    return ended
  }
  for (const deadline = Date.now() + 60_000; Date.now() < deadline; ) {
    try {
      if ((await fetch(base)).ok) return { base, stop }
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 250))
  }
  await stop()
  throw new Error('Timed out waiting for the Vite server')
}

/** Playwright's Chromium, else an installed Chrome or Edge (a clean profile either way), else the cloud image's browser. */
export async function launch(software: boolean): Promise<Browser> {
  const args = software ? [] : ['--enable-gpu', '--ignore-gpu-blocklist', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : [])]
  // `channel` picks a full browser's headless mode: Playwright's default headless shell has software WebGL only
  for (const channel of ['chromium', 'chrome', 'msedge']) {
    try {
      return await chromium.launch({ channel, args })
    } catch (e) {
      if (!/doesn't exist|is not found/.test((e as Error).message)) throw e
    }
  }
  const executablePath = [process.env.CHROMIUM_PATH, '/opt/pw-browsers/chromium'].find((p) => p && existsSync(p))
  return chromium.launch({ executablePath, args })
}

/** Adds the page's errors, thrown or logged, to `errors` as they come. */
export function collectErrors(page: Page, errors: string[]): void {
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  page.on('pageerror', (e) => errors.push(e.message))
}
