/**
 * #456 browser smoke test: a truck backs into its transfer stall (LSTP). The reversing beeper plays while it backs in,
 * and once it stands in the stall the drawn truck faces the road (cab towards +Z). The swing across the corner and the
 * legs themselves are checked in the scene model (`tests/reverse-mark.test.ts`) and the engine
 * (`tests/stall-reverse-in.test.ts`); this keeps the wiring: worker, scene, truck rig and positional sound.
 * Run with `pnpm run test:smoke`.
 */
import { type Page } from '@playwright/test'
import { expect, test } from './twinTest'
import type {} from '../../dev/devApi' // window.__tt typing
import { openTwin } from './openTwin'

/** One scripted dual truck: the smallest fixture with a stall visit. */
const FIXTURE = 'dual-truck-transaction'

// Isolate the saved beeper preference from other scenarios.
test.use({ fresh: true })

function collectErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`)
  })
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`))
  return errors
}

test('a truck backs into its transfer stall with the reversing beeper on and stands facing the road', { tag: '@equipment' }, async ({ page }) => {
  const errors = collectErrors(page)
  await openTwin(page, { scenario: FIXTURE })
  await page.waitForFunction(() => (window.__tt!.scene()?.frames ?? 0) > 3)
  // Terminal Twin opens muted (#171); the beeper voice only exists once the sound is on
  const speaker = page.getByTestId('audio-button')
  if ((await speaker.getAttribute('aria-pressed')) === 'true') await speaker.click()
  await expect(speaker).toHaveAttribute('aria-pressed', 'false')
  // The truck listening trial starts with only idle and driving enabled.
  await page.getByTestId('audio-menu-button').click()
  await page.getByRole('button', { name: 'Advanced sounds' }).click()
  await page.getByRole('checkbox', { name: 'Reversing beeper' }).check()
  await page.getByRole('button', { name: 'Done', exact: true }).click()

  // to the set-up point past the junction: the truck pauses there, then backs in
  await page.evaluate(() => window.__tt!.runUntil({ eventType: 'TruckReversingIntoStall' }))
  await page.waitForFunction(() => window.__tt!.scene()?.landside.assets === 'loaded' && Object.keys(window.__tt!.sceneState()?.truckRigs ?? {}).length === 1, undefined, {
    timeout: 30_000,
  })
  const truck = await page.evaluate(() => Object.keys(window.__tt!.sceneState()!.truckRigs)[0])
  await page.evaluate((id) => {
    window.__tt!.cameraTo(id, 40)
    window.__tt!.setSpeed(2)
    window.__tt!.play()
  }, truck)
  // the beeper plays while it backs in (polled: the display clock has to reach the reverse legs after the pause)
  await expect
    .poll(async () => (await page.evaluate(() => window.__tt!.atmosphere())).positional.voices.find((v) => v.key === `reverseBeeper:${truck}`)?.gain ?? 0, {
      timeout: 60_000,
    })
    .toBeGreaterThan(0)
  // then it stands in the stall: the beeper stops
  await expect
    .poll(async () => (await page.evaluate(() => window.__tt!.atmosphere())).positional.voices.some((v) => v.key === `reverseBeeper:${truck}`), { timeout: 60_000 })
    .toBe(false)
  await page.evaluate(() => window.__tt!.pause())

  // in the stall the drawn truck faces the road, cab towards +Z (yaw -PI/2, wrapped)
  await expect
    .poll(
      async () =>
        page.evaluate((id) => {
          const yaw = window.__tt!.sceneState()?.truckRigs[id]?.yaw ?? 0
          return Math.atan2(Math.sin(yaw), Math.cos(yaw))
        }, truck),
      { timeout: 15_000 },
    )
    .toBeCloseTo(-Math.PI / 2, 2)
  expect(errors).toEqual([])
})
