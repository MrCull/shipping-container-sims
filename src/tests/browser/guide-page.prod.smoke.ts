/** A game's guide as a web page of its own: the whole text is there without JavaScript, and the page leads to the game. */
import { expect, test } from '@playwright/test'

test.use({ javaScriptEnabled: false })

test('the Terminal Twin guide reads without JavaScript and is linked from the home page and the sitemap', { tag: '@core' }, async ({ page, request }) => {
  await page.goto('/')
  await page.locator('a[href="/sim/terminal-twin/guide"]').click()
  await expect(page.getByRole('heading', { level: 1, name: 'Terminal Twin guide' })).toBeVisible()
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/sim\/terminal-twin\/guide$/)
  await expect(page.locator('script[type="module"]')).toHaveCount(0)
  await page.getByRole('navigation', { name: 'Contents' }).getByRole('link', { name: 'Decision points' }).click()
  await expect(page.getByRole('heading', { name: 'Decision points' })).toBeInViewport()
  await expect(page.getByRole('link', { name: 'Open Terminal Twin' }).first()).toHaveAttribute('href', '/sim/terminal-twin')
  expect(await (await request.get('/sitemap.xml')).text()).toContain('/sim/terminal-twin/guide</loc>')
})
