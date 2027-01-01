/**
 * Regenerates the Terminal Twin start screen pictures (one view of each preset) and its home page cover, rendered by the
 * game itself (3D view only, no UI, no vessel labels). Re-run whenever the visuals change:
 *
 *   pnpm run tt:menu-art                 every picture
 *   pnpm run tt:card                     the home page cover only (--only home)
 *   pnpm run tt:menu-art --only peak     one of them
 *   pnpm run tt:menu-art --draft         fast and small, into .screenshots/, to try a camera
 *   pnpm run tt:menu-art --base <url>    an already-running dev server, instead of starting one
 *
 * Output (committed; terminals/pictures.ts imports it): src/sims/terminal-twin/assets/menu/<id>.webp (1920x1080, behind the
 * menu) and <id>-card.webp (480x270, on the scenario's card); the home page cover, which is also the page's share image, is
 * assets/home-card.jpg (1200x630; definition.ts imports it). Headless Chromium with software WebGL, about a minute each.
 */
import { chromium } from '@playwright/test'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const ROOT = join(fileURLToPath(import.meta.url), '..', '..')
const PORT = 5197
const { values: args } = parseArgs({
  options: { only: { type: 'string' }, draft: { type: 'boolean', default: false }, base: { type: 'string' } },
})
const ASSETS = join(ROOT, 'src/sims/terminal-twin/assets')
const OUT = args.draft ? join(ROOT, '.screenshots') : join(ASSETS, 'menu')

/**
 * The menu text covers the left third, so each view keeps its ship and cranes right of centre. `hour` is the local time
 * the run starts, `simHours` how far it runs before the picture. Pose: see modules/cameraKeys.ts#CameraPose.
 * The first ship of every preset is in ONE's pink: the views stand where, or run until, another line's ship has the quay.
 * The home page tile puts its text over the bottom half, so that view keeps the ship and cranes high and water below.
 */
const SHOTS = [
  { id: 'small', scenario: 'Small automated', hour: 5, simHours: 5.5, pose: { target: { x: 118, y: 26, z: -10 }, distance: 205, azimuth: 3.8, polar: 1.4 } },
  { id: 'normal', scenario: 'TTI Algeciras baseline', hour: 0, simHours: 12, pose: { target: { x: 450, y: 32, z: 0 }, distance: 300, azimuth: 2.55, polar: 1.42 } },
  { id: 'peak', scenario: 'TTI Algeciras, peak day', hour: 3, simHours: 16, pose: { target: { x: 500, y: 38, z: 10 }, distance: 340, azimuth: 2.55, polar: 1.42 } },
  // the planned terminal: trucks at the ends of the new blocks (the peak day has a truck backing in there at that second), then the new quay cranes and blocks from the south
  { id: 'tti-2028-normal', scenario: 'TTI Algeciras 2028, peak day', hour: 8, simHours: 8965 / 3600, pose: { target: { x: 752, y: 5, z: 425 }, distance: 70, azimuth: 0.55, polar: 1.25 } },
  { id: 'tti-2028-peak', scenario: 'TTI Algeciras 2028, peak day', hour: 6, simHours: 4, pose: { target: { x: 640, y: 20, z: 110 }, distance: 400, azimuth: 2.2, polar: 1.33 } },
  // berth 1 from the river with the wood, the tanks and Canvey Island beyond it, then the truck ends of the western blocks
  { id: 'london-gateway-normal', scenario: 'London Gateway, normal day', hour: 9, simHours: 1.5, pose: { target: { x: 250, y: 30, z: 30 }, distance: 430, azimuth: 2.3, polar: 1.27 } },
  { id: 'london-gateway-peak', scenario: 'London Gateway, peak day', hour: 6, simHours: 2, pose: { target: { x: 1450, y: 6, z: 440 }, distance: 230, azimuth: 0.7, polar: 1.25 } },
  { id: 'home', scenario: 'TTI Algeciras, peak day', hour: 1, simHours: 16, cover: true, pose: { target: { x: 450, y: 10, z: 0 }, distance: 260, azimuth: 2.55, polar: 1.3 } },
]

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function startVite() {
  const vite = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], { cwd: ROOT, stdio: 'ignore' })
  const base = `http://127.0.0.1:${PORT}`
  for (let i = 0; i < 240; i++) {
    if (vite.exitCode !== null) throw new Error(`Vite exited early with code ${vite.exitCode}`)
    if (await fetch(base).then((r) => r.ok, () => false)) return { base, stop: () => vite.kill('SIGTERM') }
    await sleep(250)
  }
  vite.kill('SIGTERM')
  throw new Error('Timed out waiting for the Vite dev server')
}

/** Runs in the page before the app: the vessel labels (modules/vesselCountdownLabels.ts) stay transparent. */
function blankVesselLabels() {
  const proto = CanvasRenderingContext2D.prototype
  for (const name of ['fillRect', 'strokeRect', 'fillText']) {
    const draw = proto[name]
    proto[name] = function (...a) {
      if (this.canvas.id === 'tt-vessel-label') return
      draw.apply(this, a)
    }
  }
}

async function shoot(browser, base, shot) {
  const size = shot.cover ? { width: 1200, height: 630 } : args.draft ? { width: 1280, height: 720 } : { width: 1920, height: 1080 }
  // twice the size, scaled down when encoded: clean edges on ropes and lattice booms
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: args.draft ? 1 : 2 })
  await page.addInitScript(blankVesselLabels)
  await page.goto(`${base}/sim/terminal-twin?quality=${args.draft ? 'medium' : 'high'}`)
  await page.waitForFunction(() => !!window.__tt)
  await page.evaluate(async ({ scenario, hour, simHours, pose }) => {
    const tt = window.__tt
    await tt.load(scenario, { seed: 7, startDateTime: new Date(2026, 5, 8, hour, 0).toISOString() })
    tt.lockDaylight(false)
    await tt.runTo(simHours * 3600)
    tt.pause()
    const style = document.createElement('style')
    style.textContent = 'body * { visibility: hidden !important } .tt-canvas { visibility: visible !important; position: fixed !important; inset: 0; z-index: 9999 } [data-testid=tt-scene] { position: fixed !important; inset: 0 }'
    document.head.append(style)
    tt.setCameraPose(pose)
  }, shot)
  await page.waitForFunction(() => ['sts', 'vessel', 'container', 'shc', 'asc'].every((k) => window.__tt.scene()[`${k}Assets`] === 'loaded'), undefined, { timeout: 120_000 })
  await page.waitForFunction(() => window.__tt.heroSettled(), undefined, { timeout: 180_000, polling: 500 })
  // a few whole frames, so the lighting, shadows and reflections of this hour are in
  const frames = await page.evaluate(() => window.__tt.scene().frames)
  await page.waitForFunction((n) => window.__tt.scene().frames > n + 4, frames, { timeout: 180_000, polling: 250 })
  const png = (await page.screenshot({ timeout: 300_000 })).toString('base64')
  await page.close()

  const encoder = await browser.newPage()
  const encode = (width, quality, type) =>
    encoder.evaluate(async ([data, w, h, q, mime]) => {
      const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob(), { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' })
      const canvas = document.createElement('canvas')
      canvas.width = img.width
      canvas.height = img.height
      canvas.getContext('2d').drawImage(img, 0, 0)
      return canvas.toDataURL(mime, q).split(',')[1]
    }, [png, width, Math.round((width * size.height) / size.width), quality, type])
  // the cover is a JPEG because link previews use it too, and not all of them read WebP
  const outputs = shot.cover
    ? [[join(args.draft ? OUT : ASSETS, 'home-card.jpg'), size.width, 0.85, 'image/jpeg']]
    : [[join(OUT, `${shot.id}.webp`), size.width, 0.8, 'image/webp'], [join(OUT, `${shot.id}-card.webp`), 480, 0.8, 'image/webp']]
  for (const [file, width, quality, type] of outputs) {
    const bytes = Buffer.from(await encode(width, quality, type), 'base64')
    await writeFile(file, bytes)
    console.log(`${file} (${Math.round(bytes.length / 1024)} KB)`)
  }
  await encoder.close()
}

await mkdir(OUT, { recursive: true })
const server = args.base ? { base: args.base, stop: () => {} } : await startVite()
const preinstalled = '/opt/pw-browsers/chromium'
const browser = await chromium.launch(existsSync(preinstalled) ? { executablePath: preinstalled } : {})
try {
  for (const shot of SHOTS.filter((s) => !args.only || s.id === args.only)) await shoot(browser, server.base, shot)
} finally {
  await browser.close()
  server.stop()
}
