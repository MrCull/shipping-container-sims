/**
 * `pnpm run tt:looks <label>`: photographs the TTI baseline from the same places at the same sim times, so a change of
 * looks has a before and an after that match. Output: `.screenshots/looks/<label>/<view>.jpg` (git-ignored).
 *
 *   pnpm run tt:looks before            on main, then
 *   pnpm run tt:looks after             on the branch
 *   pnpm run tt:looks --compare before after   labelled side-by-side pictures in `.screenshots/looks/before-vs-after/`
 *                                       (each a label, or a folder such as another worktree's)
 *   --only night-yard,quay              some views
 *   --view bow=x,y,z,distance,azimuth,polar[@hours[:dark]]
 *                                       your own camera, repeatable; read the numbers off `window.__tt.cameraPose()`
 *   --scenario <preset>                 another scenario, with `--view` only (the fixed views are the baseline's)
 *   --base <url>                        a running DEV server (the views need `window.__tt`), else one is started
 *   --software                          software WebGL, as in CI and cloud sessions (slow); default: this machine's GPU
 *
 * It judges looks only, never frame rate. Exit 1 on a page error, 2 on a usage error.
 */
import { chromium, type Browser } from '@playwright/test'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { basename, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import type {} from '../dev/devApi' // window.__tt typing
import { LOOKS, pairPictures, planLooks, UsageError, VIEW_FORMAT, type Look } from './looksPlan'

/** Only the 3D canvas: the HUD changes for its own reasons. */
const CANVAS_ONLY = 'body *{visibility:hidden!important} canvas.tt-canvas{visibility:visible!important;position:fixed!important;inset:0!important;z-index:99999}'

async function startVite(): Promise<{ base: string; stop: () => void }> {
  const port = await new Promise<number>((resolve, reject) => {
    const srv = createServer()
    srv.once('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const { port: free } = srv.address() as AddressInfo
      srv.close(() => resolve(free))
    })
  })
  const vite = spawn(process.execPath, [join('node_modules', 'vite', 'bin', 'vite.js'), '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { stdio: 'ignore' })
  const base = `http://127.0.0.1:${port}`
  const stop = (): void => {
    if (vite.exitCode === null) vite.kill('SIGTERM')
  }
  for (const deadline = Date.now() + 60_000; Date.now() < deadline; ) {
    try {
      if ((await fetch(base)).ok) return { base, stop }
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 250))
  }
  stop()
  throw new Error('Timed out waiting for the Vite dev server')
}

/** Playwright's Chromium, else an installed Chrome or Edge (a clean profile either way), else the cloud image's browser. */
async function launch(software: boolean): Promise<Browser> {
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

const LOOKS_DIR = join('.screenshots', 'looks')
const BASELINE = 'TTI Algeciras baseline'
const USAGE = `Usage: pnpm run tt:looks <label> [--only a,b] [--view ${VIEW_FORMAT}]... [--scenario preset] [--base url] [--software]
       pnpm run tt:looks --compare <before> <after>
Views: ${LOOKS.map((l) => l.name).join(', ')}`

/** Puts the pictures two runs share next to each other, labelled. The browser draws them, so no image library is needed. */
async function compare(names: readonly string[]): Promise<number> {
  if (names.length !== 2) throw new UsageError('--compare takes two labels or folders')
  const sides = names.map((name) => {
    const dir = [join(LOOKS_DIR, name), name].find((d) => existsSync(d))
    if (!dir) throw new UsageError(`No pictures at ${join(LOOKS_DIR, name)} or ${name}`)
    return { dir, label: basename(resolve(dir)) }
  }) as [{ dir: string; label: string }, { dir: string; label: string }]
  const { pairs, unpaired } = pairPictures(readdirSync(sides[0].dir), readdirSync(sides[1].dir))
  if (unpaired.length > 0) console.error(`On one side only, skipped: ${unpaired.join(', ')}`)
  if (pairs.length === 0) throw new UsageError('The two folders share no picture')
  const outDir = join(LOOKS_DIR, `${sides[0].label}-vs-${sides[1].label}`)
  mkdirSync(outDir, { recursive: true })
  const browser = await launch(true)
  try {
    const page = await browser.newPage({ viewport: { width: 3216, height: 972 } })
    await page.setContent(
      '<style>body{margin:0;background:#fff;font:600 40px sans-serif}main{display:flex;gap:16px;width:max-content}figure{margin:0}figcaption{padding:12px 16px;line-height:48px}img{display:block}</style><main></main>',
    )
    for (const file of pairs) {
      await page.evaluate(
        async (shots) => {
          const figures = shots.map(({ caption, src }) => {
            const figure = document.createElement('figure')
            const text = document.createElement('figcaption')
            text.textContent = caption
            const img = new Image()
            img.src = src
            figure.append(text, img)
            return figure
          })
          document.querySelector('main')!.replaceChildren(...figures)
          await Promise.all([...document.images].map((i) => i.decode()))
        },
        sides.map(({ dir, label }) => ({ caption: `${label}: ${file.replace(/\.jpg$/, '')}`, src: `data:image/jpeg;base64,${readFileSync(join(dir, file)).toString('base64')}` })),
      )
      const path = join(outDir, file)
      await page.locator('main').screenshot({ path, type: 'jpeg', quality: 88 })
      console.log(path)
    }
  } finally {
    await browser.close()
  }
  return 0
}

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      base: { type: 'string' },
      only: { type: 'string' },
      view: { type: 'string', multiple: true, default: [] },
      scenario: { type: 'string', default: BASELINE },
      compare: { type: 'boolean', default: false },
      software: { type: 'boolean', default: false },
    },
  })
  if (values.compare) return compare(positionals)
  const [label] = positionals
  if (!label || positionals.length > 1 || !/^[\w.-]+$/.test(label)) throw new UsageError('Give one label')
  const looks: Look[] = planLooks(values.only?.split(','), values.view)
  if (values.scenario !== BASELINE && (values.only || values.view.length === 0)) throw new UsageError('--scenario needs --view and no --only: the fixed views are the baseline\'s')
  const outDir = join(LOOKS_DIR, label)
  mkdirSync(outDir, { recursive: true })
  const server = values.base ? { base: values.base.replace(/\/$/, ''), stop: () => {} } : await startVite()
  const errors: string[] = []
  let browser: Browser | null = null
  try {
    browser = await launch(values.software)
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
    page.setDefaultTimeout(300_000)
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text())
    })
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(`${server.base}/sim/terminal-twin?quality=high`)
    await page.waitForFunction(() => !!window.__tt)
    await page.evaluate((name) => window.__tt!.load(name), values.scenario)
    await page.addStyleTag({ content: CANVAS_ONLY })
    const gpu = await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2')
      const info = gl?.getExtension('WEBGL_debug_renderer_info')
      return gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : 'unknown'
    })
    console.log(`GPU: ${gpu}`)
    let now = -1
    for (const look of looks) {
      if (look.at !== now) await page.evaluate((t) => window.__tt!.runTo(t), look.at)
      now = look.at
      await page.evaluate(
        ([p, daylight]) => {
          window.__tt!.lockDaylight(daylight)
          window.__tt!.setCameraPose(p)
        },
        [look.pose, look.daylight] as const,
      )
      await page.waitForLoadState('networkidle') // models and hero detail load on first sight
      await page.waitForTimeout(1500)
      await page.waitForFunction(() => window.__tt!.heroSettled())
      const file = join(outDir, `${look.name}.jpg`)
      await page.screenshot({ path: file, type: 'jpeg', quality: 88 })
      console.log(file)
    }
  } finally {
    await browser?.close()
    server.stop()
  }
  for (const e of errors) console.error(`page error: ${e}`)
  return errors.length > 0 ? 1 : 0
}

main().then(
  (code) => {
    process.exitCode = code
  },
  (err: unknown) => {
    const usage = err instanceof UsageError || String((err as { code?: unknown }).code).startsWith('ERR_PARSE_ARGS')
    console.error(usage ? `${(err as Error).message}\n${USAGE}` : err)
    process.exitCode = usage ? 2 : 1
  },
)
