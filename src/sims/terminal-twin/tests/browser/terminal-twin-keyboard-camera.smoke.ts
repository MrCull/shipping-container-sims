/**
 * TT-R03 browser smoke: held camera keys move the orbit camera (W pans forward, E turns, Shift pans faster, = zooms in), releasing
 * stops it, typing in a field never moves it, a camera key releases follow mode, and the dashboard is on B.
 * Dev-only `window.__tt` API. Run with `pnpm run test:smoke`.
 */
import { type Page } from '@playwright/test'
import { expect, test } from './twinTest'
import type {} from '../../dev/devApi' // window.__tt typing
import { openTwin } from './openTwin'

const pose = (page: Page) => page.evaluate(() => window.__tt!.cameraPose()!)

async function open(page: Page): Promise<void> {
  await openTwin(page, { scenario: 'landside-morning-peak' })
  await page.evaluate(() => window.__tt!.runUntil({ maxEvents: 400 }))
  await expect(page.getByTestId('tt-kpi-strip')).toBeVisible()
  await page.evaluate(() => window.__tt!.viewPreset('overview'))
}

test('held keys pan, orbit and zoom; release stops; typing is ignored; follow is released', { tag: '@camera' }, async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  await open(page)

  // W: target moves forward along the heading (away from the camera on the ground plane).
  const p0 = await pose(page)
  const heading = { x: -Math.sin(p0.azimuth), z: -Math.cos(p0.azimuth) }
  await page.keyboard.down('w')
  await page.waitForTimeout(600)
  await page.keyboard.up('w')
  const p1 = await pose(page)
  const moved = { x: p1.target.x - p0.target.x, z: p1.target.z - p0.target.z }
  expect(moved.x * heading.x + moved.z * heading.z).toBeGreaterThan(1)
  expect(p1.distance).toBeCloseTo(p0.distance, 3)

  // Release stops: the pose stays put once the key is up.
  await page.waitForTimeout(300)
  const p1b = await pose(page)
  expect(p1b.target.x).toBeCloseTo(p1.target.x, 3)
  expect(p1b.target.z).toBeCloseTo(p1.target.z, 3)

  // E: turn (azimuth changes, target stays).
  await page.keyboard.down('e')
  await page.waitForTimeout(600)
  await page.keyboard.up('e')
  const p2 = await pose(page)
  expect(Math.abs(p2.azimuth - p1b.azimuth)).toBeGreaterThan(0.05)
  expect(p2.target.x).toBeCloseTo(p1b.target.x, 3)
  expect(p2.target.z).toBeCloseTo(p1b.target.z, 3)

  // Shift+W pans too (it used to tilt), PageUp tilts towards the horizon.
  await page.keyboard.down('Shift')
  await page.keyboard.down('w')
  await page.waitForTimeout(300)
  await page.keyboard.up('w')
  await page.keyboard.up('Shift')
  const p2b = await pose(page)
  expect(Math.hypot(p2b.target.x - p2.target.x, p2b.target.z - p2.target.z)).toBeGreaterThan(1)
  expect(p2b.polar).toBeCloseTo(p2.polar, 6)
  await page.keyboard.down('PageUp')
  await page.waitForTimeout(300)
  await page.keyboard.up('PageUp')
  expect((await pose(page)).polar).toBeGreaterThan(p2b.polar + 0.05)

  // =: zoom in (distance shrinks).
  await page.keyboard.down('=')
  await page.waitForTimeout(600)
  await page.keyboard.up('=')
  const p3 = await pose(page)
  expect(p3.distance).toBeLessThan(p2.distance)

  // Typing in a field never moves the camera.
  await page.getByRole('button', { name: 'Run to…' }).click()
  const field = page.getByLabel('Target sim time')
  await field.focus()
  for (const key of ['w', 'a', 's', 'd', 'ArrowLeft', 'ArrowUp', '=', '-', 'q', 'e', 'PageUp', 'Shift+ArrowRight']) await field.press(key)
  await page.keyboard.down('w')
  await page.waitForTimeout(300)
  await page.keyboard.up('w')
  const p4 = await pose(page) // compare with a tolerance: the pose carries float noise (3.0000000000000027 vs 3.000000000000002)
  expect(p4.distance).toBeCloseTo(p3.distance, 6)
  expect(p4.azimuth).toBeCloseTo(p3.azimuth, 6)
  expect(p4.polar).toBeCloseTo(p3.polar, 6)
  for (const k of ['x', 'y', 'z'] as const) expect(p4.target[k], `target ${k}`).toBeCloseTo(p3.target[k], 6)
  await page.keyboard.press('Escape')

  // A camera key releases follow mode. Pick a truck in the terminal (visible): one that left before the display time stays
  // in sceneState() until the next frame prunes it, and the inspector shows nothing (no Follow button) for a gone truck.
  // sceneState() is written by the render loop, so the visible flag is polled, not read once.
  await page.evaluate(() => window.__tt!.runUntil({ eventType: 'TruckArrived' }))
  const visibleTruck = () =>
    page.evaluate(() => Object.entries(window.__tt!.sceneState()?.trucks ?? {}).find(([, s]) => s.visible)?.[0] ?? null)
  let truck: string | null = null
  await expect.poll(async () => (truck = await visibleTruck()), { message: 'a truck visible in the terminal after TruckArrived' }).not.toBeNull()
  await page.evaluate((id) => window.__tt!.select(id), truck)
  await page.getByTestId('tt-follow').click()
  const following = () => page.evaluate(() => window.__tt!.ui().following)
  await expect.poll(following, { message: 'Follow turns follow mode on' }).toBe(true)
  await page.mouse.move(10, 10)
  await page.keyboard.press('a')
  await expect.poll(following, { message: 'a camera key releases follow mode' }).toBe(false)

  // The dashboard is on B, not D.
  await page.keyboard.press('d')
  await expect(page.getByTestId('tt-dashboard')).toBeHidden()
  await page.keyboard.press('b')
  await expect(page.getByTestId('tt-dashboard')).toBeVisible()
  await page.keyboard.press('b')
  await expect(page.getByTestId('tt-dashboard')).toBeHidden()
  expect(errors).toEqual([])
})
