/**
 * The info window's wiring in the real app (#514): from a crane in 3D to its page, up, across, back, Show in 3D, and
 * Escape. What the pages say: `tests/components/info-window.test.ts`; their figures: `tests/quay-cranes.test.ts`.
 * Run with `pnpm run test:smoke --project=dev --grep "info window"`.
 */
import { expect, test } from './twinTest'
import type {} from '../../dev/devApi' // window.__tt typing
import { openTwin } from './openTwin'

test('info window: a crane in 3D leads to its page, all cranes, another crane and back to 3D', { tag: '@analysis' }, async ({ page }) => {
  await openTwin(page, { scenario: 'crane-split-4sts' })
  await page.evaluate(() => window.__tt!.runTo(1500))
  await page.evaluate(() => window.__tt!.pause())
  expect(await page.evaluate(() => window.__tt!.cameraTo('STS02', 200))).toBe(true)
  await expect.poll(() => page.evaluate(() => window.__tt!.screenPoint('STS02'))).not.toBeNull()
  const at = await page.evaluate(() => window.__tt!.screenPoint('STS02')!)
  await page.mouse.click(at.x, at.y)
  await expect.poll(() => page.evaluate(() => window.__tt!.ui().selectedId)).not.toBeNull()
  // a box may lie in front of the crane under the pointer: what a click picks has its own spec
  await page.evaluate(() => window.__tt!.select('STS02'))
  await page.getByTestId('tt-open-info').click()

  const title = page.getByTestId('tt-info-title')
  await expect(title).toHaveText('STS02')
  await expect(page.getByTestId('tt-info-rate')).toContainText('an hour')
  await page.getByTestId('tt-info-path').getByRole('button', { name: 'Quay cranes' }).click()
  await expect(page.getByTestId('tt-info-crane-row')).toHaveCount(4)
  await page.locator('[data-testid=tt-info-crane-row][data-id=STS03]').click()
  await expect(title).toHaveText('STS03')
  await page.getByTestId('tt-info-next-machine').click()
  await expect(title).toHaveText('STS04')
  await page.getByTestId('tt-info-back').click()
  await expect(title).toHaveText('STS03')

  await page.getByTestId('tt-info-show-3d').click()
  await expect(page.getByTestId('tt-info')).toBeHidden()
  await expect.poll(() => page.evaluate(() => window.__tt!.ui().selectedId)).toBe('STS03')

  await page.getByTestId('tt-open-info').click()
  await expect(title).toHaveText('STS03')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('tt-info')).toBeHidden()
  await expect(page.getByTestId('tt-inspector').getByTestId('tt-open-info')).toBeVisible()
})
