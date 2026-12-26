/**
 * `pnpm run tt:looks <label>`: photographs the TTI baseline from the same places at the same sim times, so a change of
 * looks has a before and an after that match. Output: `.screenshots/looks/<label>/<view>.jpg` (git-ignored).
 *
 *   pnpm run tt:looks before            on main, then
 *   pnpm run tt:looks after             on the branch
 *   --only night-yard,quay              some views
 *   --base <url>                        a running DEV server (the views need `window.__tt`), else one is started
 *   --software                          software WebGL, as in CI and cloud sessions (slow); default: this machine's GPU
 *
 * It judges looks only, never frame rate. Exit 1 on a page error, 2 on a usage error.
 */
import { chromium, type Browser } from '@playwright/test'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import type {} from '../dev/devApi' // window.__tt typing
import type { CameraPose } from '../modules/cameraKeys'

interface Look {
  name: string
  /** Sim time, s; the run starts at 08:00 local. Views are taken in this order, so it only goes up. */
  at: number
  /** Daylight lock: off lets dusk and night fall. */
  daylight: boolean
  pose: CameraPose
}

const pose = (x: number, y: number, z: number, distance: number, azimuth: number, polar: number): CameraPose => ({ target: { x, y, z }, distance, azimuth, polar })
const QUAY = pose(150, 8, -10, 90, 1.15, 1.42)
const HOUR = 3600

/** Coordinates are the TTI baseline's (scene metres: x along the quay, water towards -z). */
const LOOKS: readonly Look[] = [
  { name: 'quay', at: 3 * HOUR, daylight: true, pose: QUAY },
  { name: 'waterline', at: 3 * HOUR, daylight: true, pose: pose(170, 4, -40, 110, 2.7, 1.45) },
  { name: 'yard', at: 3 * HOUR, daylight: true, pose: pose(205, 3, 222.75, 45, 0.464, 0.73) },
  { name: 'stalls', at: 3 * HOUR, daylight: true, pose: pose(119.5, 2, 385, 30, 0.464, 1.3) },
  { name: 'trailer-park', at: 3 * HOUR, daylight: true, pose: pose(330, 2, 475, 70, 0.6, 1.25) },
  { name: 'landside', at: 3 * HOUR, daylight: true, pose: pose(405, 3, 532, 297, 0.464, 1.25) },
  { name: 'overview', at: 3 * HOUR, daylight: true, pose: pose(425, 3, 322, 993, 0.464, 0.73) },
  { name: 'dusk-quay', at: 11.1 * HOUR, daylight: false, pose: QUAY },
  { name: 'night-quay', at: 14 * HOUR, daylight: false, pose: QUAY },
  { name: 'night-yard', at: 14 * HOUR, daylight: false, pose: pose(300, 5, 180, 330, 0.45, 1.15) },
]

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

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { base: { type: 'string' }, only: { type: 'string' }, software: { type: 'boolean', default: false } },
  })
  const label = positionals[0]
  const only = values.only?.split(',')
  const unknown = only?.filter((n) => !LOOKS.some((l) => l.name === n)) ?? []
  if (!label || !/^[\w.-]+$/.test(label) || unknown.length > 0) {
    console.error(`Usage: pnpm run tt:looks <label> [--only a,b] [--base url] [--software]\nViews: ${LOOKS.map((l) => l.name).join(', ')}${unknown.length > 0 ? `\nUnknown: ${unknown.join(', ')}` : ''}`)
    return 2
  }
  const looks = LOOKS.filter((l) => !only || only.includes(l.name))
  const outDir = join('.screenshots', 'looks', label)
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
    await page.evaluate(() => window.__tt!.load('TTI Algeciras baseline'))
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
    console.error(err)
    process.exitCode = 1
  },
)
