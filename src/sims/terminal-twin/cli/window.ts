/**
 * `pnpm run tt:window <label> --open <testid>`: loads a scenario, runs it to a time, opens a window (panel, dialog) and
 * photographs the page, once per theme and size. Output: `.screenshots/windows/<label>.png` (git-ignored), or
 * `<label>-<theme>-<w>x<h>.png` each when there are several. For the 3D scene alone: `tt:looks`.
 *
 *   pnpm run tt:window bookings --open tt-gatehouse-button
 *   pnpm run tt:window slots --open tt-gatehouse-button,tt-gate-view-slots
 *                         `data-testid`s clicked in this order: the button that opens the window, then tabs in it
 *   pnpm run tt:window bays --select V001 --open tt-open-bay-viewer --theme light,dark --size 1440x900,390x844
 *                         a window opened from the inspector of a machine, ship or box; four pictures
 *   --select <id>         entity to select before the clicks
 *   --scenario <name>     preset or test fixture (default "TTI Algeciras, peak day")
 *   --time <seconds>      sim time to run to (default 10800)
 *   --size <w>x<h>[,...]  viewport (default 1440x900); a tall one shows more of a window that scrolls
 *   --theme light|dark    default light; `light,dark` for both
 *   --scale <n>           pixels per CSS pixel: 1 (default) for your own checks, 2 for a picture a person will see
 *   --base <url>          a running DEV server (it needs `window.__tt`), else one is started
 *
 * Software WebGL, one drawn frame a picture. Exit 1 on a page error or a button that cannot be clicked, 2 on a usage error.
 */
import type { Browser } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import type {} from '../dev/devApi' // window.__tt typing
import { THEME_STORAGE_KEY } from '../store/themeStore'
import { collectErrors, launch, startVite } from './browser'
import { UsageError } from './looksPlan'
import { planWindow, type WindowShot, type WindowSize } from './windowPlan'

const OUT_DIR = join('.screenshots', 'windows')
const USAGE = 'Usage: pnpm run tt:window <label> [--select id] [--open <testid>[,<testid>...]] [--scenario name] [--time seconds] [--size WxH[,WxH...]] [--theme light|dark|light,dark] [--scale n] [--base url]'

/** Loads and runs the scenario at one size, opens the window and takes a picture in each theme. */
async function photograph(browser: Browser, base: string, shot: WindowShot, size: WindowSize, errors: string[]): Promise<void> {
  const page = await browser.newPage({ viewport: size.viewport, deviceScaleFactor: shot.scale })
  page.setDefaultTimeout(300_000)
  collectErrors(page, errors)
  await page.addInitScript(([key, theme]) => localStorage.setItem(key, theme), [THEME_STORAGE_KEY, size.pictures[0]!.theme] as const)
  await page.goto(`${base}/sim/terminal-twin?quality=low&render=off`)
  await page.waitForFunction(() => !!window.__tt)
  await page.evaluate(
    async ([scenario, time]) => {
      await window.__tt!.load(scenario)
      await window.__tt!.runTo(time)
      window.__tt!.pause()
    },
    [shot.scenario, shot.time] as const,
  )
  if (shot.select) await page.evaluate((id) => window.__tt!.select(id), shot.select)
  for (const id of shot.open) await page.getByTestId(id).click({ timeout: 15_000 })
  for (const { name, theme } of size.pictures) {
    await page.evaluate((next) => window.__tt!.setTheme(next), theme)
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(500) // a window asks the worker for its data after it opens
    await page.evaluate(() => window.__tt!.renderOnce())
    const file = join(OUT_DIR, `${name}.png`)
    await page.screenshot({ path: file, animations: 'disabled' })
    console.log(file)
  }
}

async function main(): Promise<number> {
  const shot = planWindow(process.argv.slice(2))
  mkdirSync(OUT_DIR, { recursive: true })
  const server = shot.base ? { base: shot.base, stop: () => {} } : await startVite()
  let browser: Browser | null = null
  const errors: string[] = []
  try {
    const running = (browser = await launch(true))
    // a page per size, loaded at that size: the HUD lays itself out for the width it starts with
    await Promise.all(shot.sizes.map((size) => photograph(running, server.base, shot, size, errors)))
  } finally {
    await browser?.close()
    server.stop()
    for (const e of errors) console.error(`page error: ${e}`)
  }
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
