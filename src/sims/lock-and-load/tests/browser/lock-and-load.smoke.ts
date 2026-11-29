/**
 * The one Lock & Load smoke spec (spec #402: at most 3 tests, each under 30 s). Test 1 (#403): at a landscape phone
 * viewport the home tile opens /sim/lock-and-load and the level-1 reefer is lowered with the joystick and unlocked
 * with the Unlock button, both by real input. Crane state is read through the smoke-build `window.__ll` hook.
 * Test 2 (#404): on level 2, blur and the pause button release the controls held by touch and keyboard, the clock
 * holds while paused, and Resume continues with nothing held. Test 3 (#405): on level 3, touch lowers the empty
 * spreader onto the truck's box, the Lock button appears only when seated and locks it on, and lifting it clear
 * sends the truck off.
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

test('blur and pause release the controls and hold the clock', { tag: '@lock-and-load' }, async ({ page }) => {
  await page.goto('/sim/lock-and-load')
  await page.waitForFunction(() => window.__ll !== undefined)
  await page.evaluate(() => window.__ll!.loadLevel(2))
  await expect(page.getByTestId('ll-objective')).toHaveText('Lower onto Row 04 · Tier 82')

  // Hold the joystick right (trolley waterside) and the up key: both controls are live.
  const pad = await page.getByTestId('ll-joystick').boundingBox()
  const x = pad!.x + pad!.width / 2
  const y = pad!.y + pad!.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 40, y, { steps: 3 })
  await page.keyboard.down('ArrowUp')
  await page.waitForFunction(() => window.__ll!.crane().trolleyInput > 0.5 && window.__ll!.crane().hoistInput > 0, undefined, { polling: 'raf' })

  // Blur: every control is released and the running level pauses.
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await expect(page.getByTestId('ll-paused')).toBeVisible()
  const held = await page.evaluate(() => window.__ll!.crane())
  expect(held).toMatchObject({ paused: true, trolleyInput: 0, hoistInput: 0 })
  await page.evaluate(
    () =>
      new Promise<void>((done) => {
        let n = 0
        const f = () => (++n > 15 ? done() : requestAnimationFrame(f))
        requestAnimationFrame(f)
      }),
  )
  expect(await page.evaluate(() => window.__ll!.crane().levelTime)).toBe(held.levelTime)
  await page.mouse.up()
  await page.keyboard.up('ArrowUp')

  // Resume continues with nothing held; the pause button pauses again and releases a fresh hold.
  await page.getByTestId('ll-resume').click()
  await page.waitForFunction((t) => window.__ll!.crane().levelTime > t, held.levelTime, { polling: 'raf' })
  expect(await page.evaluate(() => window.__ll!.crane())).toMatchObject({ paused: false, trolleyInput: 0, hoistInput: 0 })
  await page.keyboard.down('ArrowLeft')
  await page.waitForFunction(() => window.__ll!.crane().trolleyInput < 0, undefined, { polling: 'raf' })
  await page.getByTestId('ll-pause').click()
  await expect(page.getByTestId('ll-paused')).toBeVisible()
  expect(await page.evaluate(() => window.__ll!.crane())).toMatchObject({ paused: true, trolleyInput: 0, hoistInput: 0 })
  await page.keyboard.up('ArrowLeft')
})

test('touch drives the crane through a lock: pick a box off the truck', { tag: '@lock-and-load' }, async ({ page }) => {
  await page.goto('/sim/lock-and-load')
  await page.waitForFunction(() => window.__ll !== undefined)
  await page.evaluate(() => window.__ll!.loadLevel(3))
  await expect(page.getByTestId('ll-objective')).toHaveText('Lower the spreader onto the box')
  await expect(page.getByTestId('ll-lock')).toHaveCount(0)

  const pad = await page.getByTestId('ll-joystick').locator('.joy').boundingBox()
  const cx = pad!.x + pad!.width / 2
  const cy = pad!.y + pad!.height / 2
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  await page.mouse.move(cx, cy + 24, { steps: 3 })
  await page.waitForFunction(() => window.__ll!.crane().rest !== null, undefined, { polling: 'raf', timeout: 20_000 })
  await page.mouse.up()
  expect(await page.evaluate(() => window.__ll!.crane().rest)).toMatchObject({ kind: 'truck', seated: true })
  await expect(page.getByTestId('ll-objective')).toHaveText('Seated: lock on')

  await page.getByTestId('ll-lock').tap()
  await page.waitForFunction(() => window.__ll!.crane().loaded, undefined, { polling: 'raf' })
  await expect(page.getByTestId('ll-objective')).toHaveText('Lift clear')

  // Lift with the joystick: once the box is clear of the chassis the truck drives off.
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  await page.mouse.move(cx, cy - 40, { steps: 3 })
  await page.waitForFunction(() => window.__ll!.crane().truck === 'leave', undefined, { polling: 'raf', timeout: 10_000 })
  await page.mouse.up()
  await expect(page.getByTestId('ll-objective')).toHaveText('Lower onto Row 05 · Tier 82')
})
