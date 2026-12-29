/**
 * The truck bookings panel's wiring in the real app: a click on the gatehouse in 3D opens it, Escape closes it, and the
 * bottom bar's button opens it too. What it shows: `tests/components/gatehouse-panel.test.ts`; what counts as the
 * gatehouse: `tests/picking.test.ts`. Run with `pnpm run test:smoke --project=dev --grep "gatehouse"`.
 */
import { expect, test } from './twinTest'
import type {} from '../../dev/devApi' // window.__tt typing
import { openTwin } from './openTwin'

test('gatehouse: a click on it in 3D opens the truck bookings, Escape and the button work too', { tag: '@analysis' }, async ({ page }) => {
  await openTwin(page, { scenario: 'truck-appointment-windows' })
  await page.evaluate(() => window.__tt!.runTo(2400))
  await page.evaluate(() => window.__tt!.pause())
  const panel = page.getByTestId('tt-gatehouse')
  await expect(panel).toBeHidden()
  expect(await page.evaluate(() => window.__tt!.cameraTo('gate', 90))).toBe(true)
  await page.waitForTimeout(400)

  // the pointer shows where the gatehouse is: walk it over the middle of the view until it does
  const canvas = page.locator('.tt-canvas')
  const box = (await canvas.boundingBox())!
  let at: { x: number; y: number } | null = null
  for (let dy = -150; dy <= 150 && !at; dy += 30)
    for (let dx = -300; dx <= 300 && !at; dx += 40) {
      const p = { x: box.x + box.width / 2 + dx, y: box.y + box.height / 2 + dy }
      await page.mouse.move(p.x, p.y)
      if ((await canvas.evaluate((el) => (el as HTMLElement).style.cursor)) === 'pointer' && (await page.evaluate((q) => window.__tt!.pickAt(q.x, q.y), p)) === null) at = p
    }
  expect(at, 'a point on the gatehouse').not.toBeNull()
  await page.mouse.click(at!.x, at!.y)
  await expect(panel).toBeVisible()
  await expect(page.getByTestId('tt-gate-fact-total').locator('strong')).toHaveText(/^\d+$/)

  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
  await page.getByTestId('tt-gatehouse-button').click()
  await expect(panel).toBeVisible()
})
