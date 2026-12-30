/**
 * TT-16 production-build check: ECharts is a lazy chunk that is not fetched when
 * the sim opens, only when its Charts tab first opens (served by `vite preview`).
 */
import { expect, test } from '@playwright/test'
import { openTwin } from './openTwin'
import { pickScenario } from './scenarioPicker'

/** A fresh load selects the TTI baseline (#156); these checks run on the small tracer fixture. */
const TRACER = 'tracer-1sts-10-boxes'

test('ECharts is not in the initial load and is fetched when the Charts tab first opens', { tag: '@core' }, async ({ page }) => {
  const scripts: string[] = []
  page.on('request', (r) => {
    if (r.resourceType() === 'script') scripts.push(r.url())
  })
  await openTwin(page, { devApi: false })
  await pickScenario(page, TRACER)
  await page.getByRole('button', { name: 'Start' }).click()
  await expect(page.getByRole('dialog', { name: /new scenario/i })).toBeHidden()
  await page.waitForTimeout(800)
  expect(scripts.filter((u) => /chartLib|echarts|ChartsTab/i.test(u))).toEqual([])

  await page.keyboard.press('b')
  await expect(page.getByTestId('tt-info-overview')).toBeVisible()
  await page.waitForTimeout(500)
  expect(scripts.filter((u) => /chartLib|echarts|ChartsTab/i.test(u))).toEqual([]) // nor by the overview
  await page.getByTestId('tt-info-main-charts').click()
  await expect.poll(() => scripts.some((u) => /chartLib/i.test(u))).toBe(true)
  // none of our own initially loaded scripts contain the library (analytics is third-party, and blocked in cloud sessions)
  const own = new URL(page.url()).origin
  const initial = scripts.filter((u) => new URL(u).origin === own && !/chartLib|ChartsTab/i.test(u))
  expect(initial.length).toBeGreaterThan(0)
  for (const url of initial) {
    const body = await (await page.request.get(url)).text()
    expect(body, url).not.toContain('echarts')
  }
})

test('the Dashboard button opens the overview, and its Charts tab draws in the production build', { tag: '@core' }, async ({ page }) => {
  await openTwin(page, { devApi: false })
  await pickScenario(page, TRACER)
  await page.getByRole('button', { name: 'Start' }).click()
  await expect(page.getByRole('dialog', { name: /new scenario/i })).toBeHidden()
  await page.getByTestId('tt-dashboard-button').click()
  await expect(page.getByTestId('tt-info-overview')).toBeVisible()
  await page.getByTestId('tt-info-main-charts').click()
  await expect(page.getByTestId('tt-dashboard-charts')).toBeVisible()
  await expect(page.getByTestId('tt-dashboard-gantt').locator('canvas').first()).toBeVisible()
})

test('a failed Charts chunk load shows an error in the production build', { tag: '@core' }, async ({ page }) => {
  await openTwin(page, { devApi: false })
  await pickScenario(page, TRACER)
  await page.getByRole('button', { name: 'Start' }).click()
  await expect(page.getByRole('dialog', { name: /new scenario/i })).toBeHidden()
  await page.route(/ChartsTab/, (route) => route.abort())
  await page.getByTestId('tt-dashboard-button').click()
  await page.getByTestId('tt-info-main-charts').click()
  await expect(page.getByTestId('tt-dashboard-error')).toBeVisible()
})
