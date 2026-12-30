/** The pages `tt:window` photographs: loading a scenario to a time, opening the window, taking the pictures (cli/window.ts). */
import type { Browser, Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import type {} from '../dev/devApi' // window.__tt typing
import { THEME_STORAGE_KEY } from '../store/themeStore'
import { collectErrors } from './browser'
import type { WindowShot, WindowSize } from './windowPlan'

export const OUT_DIR = join('.screenshots', 'windows')
/** One Esc closes one thing (modules/escape.ts); this many close everything a set of clicks can leave open. */
const ESCAPES = 8

export interface TwinPage {
  page: Page
  /** Page errors since they were last taken. */
  errors: string[]
  /** Sim time the page stands at, to notice one that has reloaded itself. */
  at: number
}

const displayTime = (page: Page): Promise<number | null> => page.evaluate(() => (window.__tt?.config() ? window.__tt.clock().displayTime : null))

/** A new page with the scenario run to its time. The HUD lays itself out for the width it starts with, so one page per size. */
export async function loadPage(browser: Browser, base: string, shot: WindowShot, size: WindowSize): Promise<TwinPage> {
  // the locale of the browser decides the clock and the units: metric and 24 hours, as at the terminal
  const page = await browser.newPage({ viewport: size.viewport, deviceScaleFactor: shot.scale, locale: 'en-GB' })
  page.setDefaultTimeout(300_000)
  const errors: string[] = []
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
  return { page, errors, at: (await displayTime(page)) ?? -1 }
}

/** Whether the page still stands where `loadPage` left it: an edit can make Vite reload it. */
export async function stillLoaded({ page, at }: TwinPage): Promise<boolean> {
  try {
    return (await displayTime(page)) === at
  } catch {
    return false // reloading at this moment
  }
}

/** Opens the window and takes a picture in each theme. Returns the files. */
export async function photograph({ page }: TwinPage, shot: WindowShot, size: WindowSize): Promise<string[]> {
  mkdirSync(OUT_DIR, { recursive: true })
  await page.setViewportSize(size.viewport)
  await page.mouse.move(0, 0)
  for (let i = 0; i < ESCAPES; i++) await page.keyboard.press('Escape')
  if (shot.select) await page.evaluate((id) => window.__tt!.select(id), shot.select)
  for (const { testid, choose } of shot.open) {
    const target = page.getByTestId(testid)
    if (choose) await target.selectOption(choose, { timeout: 15_000 })
    else await target.click({ timeout: 15_000 })
  }
  const files: string[] = []
  for (const { name, theme } of size.pictures) {
    await page.evaluate((next) => window.__tt!.setTheme(next), theme)
    await page.waitForLoadState('networkidle')
    if (shot.hover) await page.getByTestId(shot.hover).first().hover({ timeout: 15_000 })
    await page.waitForTimeout(500) // a window asks the worker for its data after it opens
    await page.evaluate(() => window.__tt!.renderOnce())
    const path = join(OUT_DIR, `${name}.png`)
    const target = shot.crop ? page.getByTestId(shot.crop) : page
    await target.screenshot({ path, animations: 'disabled', timeout: 30_000 })
    files.push(path)
  }
  return files
}
