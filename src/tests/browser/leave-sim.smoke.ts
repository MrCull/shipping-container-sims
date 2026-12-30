/**
 * Leaving a game in progress asks first (`LeaveSimDialog.vue`): the MENU button, a sim's own menu button and the
 * browser's back button. Run with `pnpm run test:smoke`.
 */
import { expect, test, type Page } from '@playwright/test'

const dialog = (page: Page) => page.getByTestId('leave-sim-dialog')
const menu = (page: Page) => page.locator('.sim-header .back-btn')

test('Terminal Twin asks before a run is left, pauses it meanwhile, and carries on after Keep playing', { tag: '@core' }, async ({ page }) => {
  await page.goto('/')
  await page.getByTestId('game-tile-terminal-twin').click()
  // the start screen has nothing to lose
  await expect(page.getByTestId('tt-home')).toBeVisible()
  await menu(page).click()
  await expect(page).toHaveURL((url) => url.pathname === '/')

  // a small run without the 3D view: only the question is under test
  await page.evaluate(() => window.__appVisit!('/sim/terminal-twin?render=off'))
  await page.waitForFunction(() => window.__tt !== undefined)
  await page.evaluate(() => window.__tt!.load('tracer-1sts-10-boxes'))
  await expect(page.locator('.tt-topbar')).toBeVisible()
  await page.evaluate(() => window.__tt!.play())
  const paused = () => page.evaluate(() => window.__tt!.clock().paused)
  expect(await paused()).toBe(false)

  await menu(page).click()
  await expect(dialog(page)).toBeVisible()
  await expect(page.getByTestId('leave-sim-stay')).toBeFocused()
  expect(await paused()).toBe(true)
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toHaveCount(0)
  expect(await paused()).toBe(false)

  // the browser's back button asks too
  await page.evaluate(() => window.history.back())
  await page.getByTestId('leave-sim-stay').click()
  await expect(dialog(page)).toHaveCount(0)
  await expect(page).toHaveURL((url) => url.pathname === '/sim/terminal-twin')

  await menu(page).click()
  await page.getByTestId('leave-sim-go').click()
  await expect(page).toHaveURL((url) => url.pathname === '/')

  // a run that has ended has nothing to interrupt
  await page.evaluate(() => window.__appVisit!('/sim/terminal-twin?render=off'))
  await page.waitForFunction(() => window.__tt !== undefined)
  await page.evaluate(() => window.__tt!.load('tracer-1sts-10-boxes').then(() => window.__tt!.runTo(1e6)))
  await page.waitForFunction(() => window.__tt!.report().ended)
  await menu(page).click()
  await expect(page).toHaveURL((url) => url.pathname === '/')
})

test("Box Empire's own menu button keeps the game when the player stays", { tag: '@core' }, async ({ page }) => {
  await page.goto('/sim/box-empire')
  await page.getByRole('button', { name: /sandbox/i }).first().click()
  const own = page.getByTitle('Back to main menu')
  await own.dispatchEvent('click') // the onboarding card may cover it
  await page.getByTestId('leave-sim-stay').click()
  await expect(dialog(page)).toHaveCount(0)
  await expect(own).toBeVisible()
  await own.dispatchEvent('click')
  await page.getByTestId('leave-sim-go').click()
  await expect(page).toHaveURL((url) => url.pathname === '/')
})
