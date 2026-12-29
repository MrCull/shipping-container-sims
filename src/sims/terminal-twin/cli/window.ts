/**
 * `pnpm run tt:window <label> --open <testid>`: loads a scenario, runs it to a time, opens a window (panel, dialog) and
 * photographs the page. Output: `.screenshots/windows/<label>.png` (git-ignored). For the 3D scene alone: `tt:looks`.
 *
 *   pnpm run tt:window bookings --open tt-gatehouse-button
 *   pnpm run tt:window slots --open tt-gatehouse-button,tt-gate-view-slots
 *                         `data-testid`s clicked in this order: the button that opens the window, then tabs in it
 *   --select <id>         a machine to select first: `--select SHC02 --open tt-open-info` shows its page, and
 *                         `tt-open-info,tt-info-path` the page of all shuttles
 *   --scenario <name>     preset or test fixture (default "TTI Algeciras, peak day")
 *   --time <seconds>      sim time to run to (default 10800)
 *   --size <w>x<h>        viewport (default 1440x900)
 *   --theme light|dark    default light
 *   --scale <n>           pixels per CSS pixel: 1 (default) for your own checks, 2 for a picture a person will see
 *   --base <url>          a running DEV server (it needs `window.__tt`), else one is started
 *
 * Software WebGL, one drawn frame. Exit 1 on a page error or a button that cannot be clicked, 2 on a usage error.
 */
import type { Browser } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import type {} from '../dev/devApi' // window.__tt typing
import { THEME_STORAGE_KEY } from '../store/themeStore'
import { collectErrors, launch, startVite } from './browser'
import { UsageError } from './looksPlan'
import { planWindow } from './windowPlan'

const OUT_DIR = join('.screenshots', 'windows')
const USAGE = 'Usage: pnpm run tt:window <label> [--select id] [--open <testid>[,<testid>...]] [--scenario name] [--time seconds] [--size WxH] [--theme light|dark] [--scale n] [--base url]'

async function main(): Promise<number> {
  const shot = planWindow(process.argv.slice(2))
  mkdirSync(OUT_DIR, { recursive: true })
  const server = shot.base ? { base: shot.base, stop: () => {} } : await startVite()
  let browser: Browser | null = null
  const errors: string[] = []
  try {
    browser = await launch(true)
    const page = await browser.newPage({ viewport: shot.viewport, deviceScaleFactor: shot.scale })
    page.setDefaultTimeout(300_000)
    collectErrors(page, errors)
    await page.addInitScript(([key, theme]) => localStorage.setItem(key, theme), [THEME_STORAGE_KEY, shot.theme] as const)
    await page.goto(`${server.base}/sim/terminal-twin?quality=low&render=off`)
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
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(500) // a window asks the worker for its data after it opens
    await page.evaluate(() => window.__tt!.renderOnce())
    const file = join(OUT_DIR, `${shot.label}.png`)
    await page.screenshot({ path: file, animations: 'disabled' })
    console.log(file)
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
