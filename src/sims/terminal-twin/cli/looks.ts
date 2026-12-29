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
 *   --view grab=STS01,distance,azimuth,polar@1535.8s
 *                                       aimed at a machine, vessel or box where it is at that second (`s`) or hour
 *   --scenario <name>                   another preset or test fixture, with `--view` only (the fixed views are the baseline's)
 *   --base <url>                        a running DEV server (the views need `window.__tt`), else one is started
 *   --software                          software WebGL, as in CI and cloud sessions (slow); default: this machine's GPU
 *
 * It judges looks only, never frame rate. Exit 1 on a page error, 2 on a usage error.
 */
import type { Browser } from '@playwright/test'
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import type {} from '../dev/devApi' // window.__tt typing
import { launch, startVite } from './browser'
import { LOOKS, pairPictures, planLooks, UsageError, VIEW_FORMAT, type Look } from './looksPlan'

/** Only the 3D canvas: the HUD changes for its own reasons. */
const CANVAS_ONLY = 'body *{visibility:hidden!important} canvas.tt-canvas{visibility:visible!important;position:fixed!important;inset:0!important;z-index:99999}'

const LOOKS_DIR = join('.screenshots', 'looks')
const BASELINE = 'TTI Algeciras baseline'
const USAGE = `Usage: pnpm run tt:looks <label> [--only a,b] [--view ${VIEW_FORMAT}]... [--scenario name] [--base url] [--software]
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
      const found = await page.evaluate(
        ([p, daylight, entity]) => {
          const tt = window.__tt!
          tt.lockDaylight(daylight)
          if (entity && !tt.cameraTo(entity)) return false
          tt.setCameraPose(entity ? { ...p, target: tt.cameraPose()!.target } : p)
          return true
        },
        [look.pose, look.daylight, look.entity] as const,
      )
      if (!found) throw new UsageError(`View ${look.name}: no ${look.entity} in "${values.scenario}" at ${look.at} s`)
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
