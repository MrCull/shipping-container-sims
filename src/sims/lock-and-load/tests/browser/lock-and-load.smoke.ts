/**
 * The one Lock & Load smoke spec (spec #402: at most 3 tests, each under 30 s). Test 1 (#403): at a landscape phone
 * viewport the home tile opens /sim/lock-and-load and the level-1 reefer is lowered with the joystick and unlocked
 * with the Unlock button, both by real input. Crane state is read through the smoke-build `window.__ll` hook.
 * Tests 2 and 3 (touch through a lock; blur and pause release the controls) come with later tickets.
 */
import { expect, test } from '@playwright/test'
import type {} from '../../dev/devApi' // window.__ll typing

test.use({ viewport: { width: 844, height: 390 }, hasTouch: true })

test('the home tile opens Lock & Load and level 1 is lowered and unlocked by real input', { tag: '@lock-and-load' }, async ({ page }) => {
  await page.goto('/')
  await page.getByTestId('game-tile-lock-and-load').tap()
  await expect(page).toHaveURL(/\/sim\/lock-and-load$/)
  await page.waitForFunction(() => window.__ll !== undefined)
  await expect(page.getByTestId('ll-objective')).toHaveText('Lower onto Row 03 · Tier 82')
  await expect(page.getByTestId('ll-lock')).toHaveCount(0)

  // Drag the joystick knob half way down (a gentle lowering speed that lands softly), hold until the box rests.
  const pad = await page.getByTestId('ll-joystick').locator('.joy').boundingBox()
  const cx = pad!.x + pad!.width / 2
  const cy = pad!.y + pad!.height / 2
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  await page.mouse.move(cx, cy + 24, { steps: 3 })
  await page.waitForFunction(() => window.__ll!.crane().rest !== null, undefined, { polling: 'raf', timeout: 20_000 })
  await page.mouse.up()
  expect(await page.evaluate(() => window.__ll!.crane().rest?.seated)).toBe(true)

  await page.getByTestId('ll-lock').tap()
  await expect(page.getByTestId('ll-result')).toBeVisible()
  const result = await page.evaluate(() => window.__ll!.lastResult())
  expect(result).toMatchObject({ level: 1, hardImpacts: 0 })
  await expect(page.getByTestId('ll-medal')).toHaveText(/Bronze|Silver|Gold|Master/)
})
