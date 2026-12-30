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

test('info window: from a yard crane to its block, along the blocks with the arrow keys, and to a bay', { tag: '@analysis' }, async ({ page }) => {
  await openTwin(page, { scenario: 'landside-morning-peak' })
  await page.evaluate(() => window.__tt!.runTo(1500))
  await page.evaluate(() => window.__tt!.pause())
  await page.evaluate(() => window.__tt!.select('B01-ASC1'))
  await page.getByTestId('tt-open-info').click()
  const title = page.getByTestId('tt-info-title')
  await expect(title).toHaveText('B01 WSTP crane')
  await page.getByTestId('tt-info-block-wait').getByRole('button', { name: 'block B01' }).click()
  await expect(title).toHaveText('Block B01')

  await expect(page.getByTestId('tt-info-block-strip')).toBeVisible() // the keys work once the figures are there
  await page.keyboard.press('ArrowRight')
  await expect(title).toHaveText('Block B02')
  await page.keyboard.press('ArrowRight')
  await expect(title).toHaveText('Block B01')

  // a click three quarters along a row opens the bay there
  const row = page.getByTestId('tt-info-row-1')
  const box = (await row.boundingBox())!
  await row.click({ position: { x: box.width * 0.75, y: box.height / 2 } })
  const [, bay, of] = /Bay (\d+) of (\d+)/.exec((await page.getByTestId('tt-info-bay').textContent())!)!
  expect(Number(bay)).toBe(Math.ceil(0.75 * Number(of)))

  // up to the whole yard, and from a bay on its map to that bay end on
  await page.getByTestId('tt-info-path').getByRole('button', { name: 'Yard' }).click()
  await expect(title).toHaveText('Yard')
  const map = page.getByTestId('tt-info-map-B02')
  const area = (await map.boundingBox())!
  await map.click({ position: { x: area.width / 2, y: area.height * 0.4 } })
  await expect(title).toHaveText('Block B02')
  await expect(page.getByTestId('tt-info-bay')).toContainText(`Bay ${Math.ceil(0.4 * Number(of))} of`)
  await expect(page.getByTestId('tt-info-bay')).toBeInViewport()

  await page.getByTestId('tt-info-show-3d').click()
  await expect(page.getByTestId('tt-info')).toBeHidden()
})
