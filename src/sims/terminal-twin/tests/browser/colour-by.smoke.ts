/**
 * Spec #116 / #130 / #168: the Colour by menu and the ROB display (Show, Grey, Hide, in the top bar), wired to the running
 * twin. Fixture `rob-bays` (a feeder with 3 ROB bays of 7). A mode picked in the menu reaches the scene
 * (`sceneState().colour`), and one picked in the bay viewer changes its cells and not the scene; the ROB display hides the ROB cells in the bay viewer
 * (Hide), greys them (Grey, the default) or keeps them (Show). The menu itself (modes, legend per mode, closing on a pick
 * and on an outside click, the remembered mode and ROB display) is a component test (`tests/components/colour-by-menu.test.ts`,
 * #332); the bay viewer colour per mode is `tests/bay-view.test.ts`; the 3D tints per mode, time-based modes and the ROB
 * boxes per display are checked in Node (`tests/headless-scene-vessel.test.ts`, #331). The last test (`@load`, never in
 * CI) checks that switching modes on the full TTI yard does not cost frame time. Screenshot: .screenshots/colour-by.png.
 * Run with `pnpm run test:smoke --project=dev --grep "colour by"`.
 */
import { type Page } from '@playwright/test'
import { expect, test } from './twinTest'
import type {} from '../../dev/devApi' // window.__tt typing
import { openTwin } from './openTwin'
import { openHudMenu } from './hudMenus'

function collectErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`)
  })
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`))
  return errors
}

async function open(page: Page, scenario = 'rob-bays'): Promise<void> {
  await openTwin(page, { scenario })
  await expect(page.getByRole('dialog', { name: /new scenario/i })).toBeHidden()
  await page.waitForFunction(() => (window.__tt!.scene()?.frames ?? 0) > 5)
}

const select = (page: Page) => page.getByTestId('tt-colour-by-select')

async function openMenu(page: Page): Promise<void> {
  if (!(await page.getByTestId('tt-colour-by-panel').isVisible())) await page.getByTestId('tt-colour-by').click()
  await expect(page.getByTestId('tt-colour-by-panel')).toBeVisible()
}

/** Picks a mode in the menu; the menu closes on the pick (#168), so it is open again only when a legend is read. */
async function setMode(page: Page, mode: string): Promise<void> {
  await openMenu(page)
  await select(page).selectOption(mode)
  await expect(page.getByTestId('tt-colour-by-panel')).toBeHidden()
  await expect.poll(() => page.evaluate(() => window.__tt!.sceneState()!.colour.mode)).toBe(mode)
}

/** The ROB display the 3D view and the bay viewer draw with (`show`, `grey` or `hide`), as the dev API reports it. */
const robDisplayOf = (page: Page) => page.evaluate(() => window.__tt!.sceneState()!.colour.robDisplay)

test('colour by: the menu recolours the 3D boxes, and the bay viewer has its own list', { tag: '@vessel' }, async ({ page }) => {
  test.slow()
  const errors = collectErrors(page)
  await open(page)
  await page.evaluate(() => window.__tt!.runUntil({ eventType: 'VesselBerthed' }))

  await setMode(page, 'weight')
  const sceneMode = () => page.evaluate(() => window.__tt!.sceneState()!.colour.mode)
  const viewerMode = page.getByTestId('tt-bay-colour-mode')

  // length: one colour per class (the legend per mode is the component test); the 3D view keeps its own mode
  await page.evaluate(() => window.__tt!.select('V001'))
  await page.getByTestId('tt-open-bay-viewer').click()
  await expect(page.getByTestId('tt-bay-viewer')).toBeVisible()
  await expect(viewerMode).toHaveValue('default')
  await viewerMode.selectOption('length')
  expect(await sceneMode()).toBe('weight')
  const cells = page.locator('[data-testid=tt-bay-cell]:not([data-continuation])[data-key]:not([data-key=""])')
  await expect(cells.first()).toBeVisible()
  const keys = new Set(await cells.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.key)))
  expect([...keys].every((k) => ['20', '40', '45'].includes(k!))).toBe(true)
  const fill = (key: string) =>
    page.locator(`[data-testid=tt-bay-cell][data-key="${key}"]:not([data-continuation])`).first().evaluate((e) => getComputedStyle(e).backgroundColor)
  const lengths = [...keys] as string[]
  expect(lengths.length).toBeGreaterThan(0)
  const fills = await Promise.all(lengths.map((k) => fill(k)))
  expect(new Set(fills).size).toBe(fills.length) // one fill per class
  await expect(page.getByTestId('tt-bay-legend')).toContainText('45 (40 ft high cube)')

  // weight: the viewer shades each cell by its tonnes and shows how the weight sits (#512)
  await viewerMode.selectOption('weight')
  await expect(page.getByTestId('tt-bay-weight')).toBeVisible()

  // POD cells carry ports; a pick in the menu does not change the viewer
  await viewerMode.selectOption('pod')
  await setMode(page, 'line')
  await expect(viewerMode).toHaveValue('pod')
  await expect.poll(async () => (await cells.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.key))).some((k) => /^[A-Z]{5}$/.test(k ?? ''))).toBe(true)
  await page.evaluate(() => window.__tt!.renderOnce()) // render is off: draw the frame the screenshot keeps
  await page.screenshot({ path: '.screenshots/colour-by.png' })

  // back to State: the 3D view stays by line
  await viewerMode.selectOption('default')
  expect(await sceneMode()).toBe('line')
  expect(errors).toEqual([])
})

test('colour by: the ROB display (Show, Grey, Hide) draws the ROB cells in the bay viewer', { tag: '@vessel' }, async ({ page }) => {
  test.slow()
  const errors = collectErrors(page)
  await open(page)
  await page.evaluate(() => window.__tt!.runUntil({ eventType: 'VesselBerthed' }))
  // default: Grey, the state view hatches the ROB cells
  expect(await robDisplayOf(page)).toBe('grey')
  await openHudMenu(page, 'display')
  await expect(page.getByTestId('tt-rob-display')).toHaveAttribute('data-mode', 'grey')
  await page.keyboard.press('Escape') // the open menu covers the inspector

  await page.evaluate(() => window.__tt!.select('V001'))
  await page.getByTestId('tt-open-bay-viewer').click()
  await expect(page.getByTestId('tt-bay-viewer')).toBeVisible()
  await page.locator('[data-testid^=tt-bay-strip-][data-state=rob]').first().click()
  const robCells = page.locator('[data-testid=tt-bay-cell][data-status=rob]')
  const shown = await robCells.count()
  expect(shown).toBeGreaterThan(10)
  expect(await robCells.first().evaluate((e) => getComputedStyle(e).backgroundImage)).toContain('repeating-linear-gradient')

  // Hide: the scene takes it, no ROB cell in the bay viewer, the strip still marks the ROB bay (#159)
  await openHudMenu(page, 'display') // a click elsewhere closed it
  await page.getByTestId('tt-rob-hide').click()
  await expect(page.getByTestId('tt-rob-display')).toHaveAttribute('data-mode', 'hide')
  await expect.poll(() => robDisplayOf(page)).toBe('hide')
  await expect(robCells).toHaveCount(0)
  await expect(page.locator('[data-testid^=tt-bay-strip-][data-state=rob]').first()).toBeVisible()

  // Show: the ROB cells come back; the bay viewer's ROB cells stay grey (#223)
  await page.getByTestId('tt-rob-show').click()
  await expect.poll(() => robDisplayOf(page)).toBe('show')
  await expect(robCells).toHaveCount(shown)
  await page.getByTestId('tt-bay-colour-mode').selectOption('line')
  await expect.poll(async () => robCells.first().evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgb(200, 202, 205)')

  // Grey again: the grey comes back in every mode
  await openHudMenu(page, 'display') // a click elsewhere closed it
  await page.getByTestId('tt-rob-grey').click()
  await expect(robCells).toHaveCount(shown)
  await expect.poll(async () => robCells.first().evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgb(200, 202, 205)')
  expect(errors).toEqual([])
})

test('colour by: switching modes on the full TTI yard costs no frame time @load', { tag: '@vessel' }, async ({ page }) => {
  test.setTimeout(900_000)
  const errors = collectErrors(page)
  await open(page, 'TTI Algeciras baseline')
  await page.evaluate(() => window.__tt!.setQuality('high'))
  await page.waitForFunction(() => (window.__tt!.scene()?.containers ?? 0) > 8_000, undefined, { timeout: 120_000 })
  await page.waitForFunction(() => window.__tt!.scene()!.containerAssets === 'loaded', undefined, { timeout: 60_000 })
  await page.evaluate(() => window.__tt!.cameraTo('STS104', 400))
  const pose = async (): Promise<number> => {
    const frames = await page.evaluate(() => window.__tt!.scene()!.frames)
    await page.waitForFunction((f) => window.__tt!.scene()!.frames > f + 15, frames, { timeout: 420_000 })
    return page.evaluate(() => window.__tt!.perf().stats.poseMs)
  }
  const base = await pose()
  const cost: Record<string, number> = {}
  for (const mode of ['line', 'pod', 'weight', 'iso', 'special', 'flow', 'dwell', 'departure', 'transit', 'call']) {
    await setMode(page, mode)
    cost[mode] = await pose()
    // Ratios, not absolutes: a coloured frame poses within 1.5 x the livery frame (plus 3 ms of noise).
    expect(cost[mode], `${mode} ${JSON.stringify(cost)} base ${base}`).toBeLessThan(base * 1.5 + 3)
  }
  test.info().annotations.push({ type: 'pose-ms', description: JSON.stringify({ base, ...cost }) })
  expect(errors).toEqual([])
})
