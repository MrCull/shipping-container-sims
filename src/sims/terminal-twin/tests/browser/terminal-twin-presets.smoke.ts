/**
 * TT-15 browser smoke test: presets, the live plan preview, validation and the kinematics readouts through the real
 * setup dialog; the TTI preset runs in the browser. Run with `pnpm run test:smoke` (not part of `pnpm test`).
 */
import { type Page } from '@playwright/test'
import { expect, test } from './twinTest'
import type {} from '../../dev/devApi' // window.__tt typing
import { presets } from '../../terminals/presets'
import { openAdvanced, openSettings, openSetupTab, pickScenario } from './scenarioPicker'
import { openTwin } from './openTwin'

async function openDialog(page: Page) {
  await openTwin(page)
  const dialog = page.getByRole('dialog', { name: /new scenario/i })
  // A fresh page opens the dialog itself; only reopen it when a scenario is already loaded.
  if (!(await dialog.isVisible())) await page.getByRole('button', { name: /new scenario/i }).click()
  await expect(dialog).toBeVisible()
  await openSettings(dialog)
  return dialog
}

test('the dialog offers every preset and marks the TTI bay count as an assumption', { tag: '@setup' }, async ({ page }) => {
  const dialog = await openDialog(page)
  for (const name of Object.keys(presets)) {
    await expect(dialog.locator(`[data-testid="tt-preset-card"][data-scenario="${name}"]`)).toBeVisible()
  }
  await pickScenario(dialog, 'TTI Algeciras baseline')
  await expect(dialog.getByTestId('tt-bays-assumption')).toBeVisible()
  await expect(dialog.getByTestId('tt-summary-sts')).toHaveText('8')
  await openSetupTab(dialog, 'yard')
  await expect(dialog.locator('[data-testid^="tt-plan-block-"]')).toHaveCount(16)
  await expect(dialog.locator('[data-testid^="tt-plan-sts-"]')).toHaveCount(8)
  await expect(dialog.getByTestId('tt-yard-start-prefilled')).toBeChecked()
})

test('a fresh load opens on Scenarios with the TTI baseline selected, by its plain name only', { tag: '@setup' }, async ({ page }) => {
  const dialog = await openDialog(page)
  await expect(dialog.getByTestId('tt-tab-scenarios')).toHaveAttribute('aria-selected', 'true')
  await expect(dialog.locator('[data-testid="tt-preset-card"][data-scenario="TTI Algeciras baseline"]')).toHaveAttribute('aria-checked', 'true')
  const detail = dialog.getByTestId('tt-scenario-detail')
  await expect(detail).toHaveAttribute('data-scenario', 'TTI Algeciras baseline')
  await expect(detail.getByTestId('tt-detail-name')).toHaveText('TTI Algeciras today: normal day')
  // #156: no technical id as visible text anywhere in the dialog
  await expect(dialog).not.toContainText('TTI Algeciras baseline')
  await expect(detail.getByTestId('tt-detail-id')).toHaveCount(0)
})

test('two tabs with counts from the data; the detail pane shows chips and sketch, never the technical name', { tag: '@setup' }, async ({ page }) => {
  const dialog = await openDialog(page)
  await dialog.getByTestId('tt-tab-scenarios').click()
  const cards = dialog.getByTestId('tt-preset-card')
  await expect(cards).toHaveCount(Object.keys(presets).length)
  await expect(dialog.getByTestId('tt-count-scenarios')).toHaveText(String(Object.keys(presets).length))
  // The technical name is not on the list rows, only in the detail pane.
  await expect(cards.first()).not.toContainText('Small automated')
  await pickScenario(dialog, 'TTI Algeciras, peak day')
  const detail = dialog.getByTestId('tt-scenario-detail')
  await expect(detail.getByTestId('tt-detail-name')).toHaveText('TTI Algeciras today: peak day')
  await expect(detail.getByTestId('tt-chip-sts')).toHaveText('Quay cranes: 8')
  await expect(detail.getByTestId('tt-chip-fill')).toHaveText('Yard 75% full')
  await expect(detail.locator('svg.sketch')).toBeVisible()
  await expect(detail).toHaveAttribute('data-scenario', 'TTI Algeciras, peak day')
  await expect(detail).not.toContainText('TTI Algeciras, peak day')
  await expect(detail.getByTestId('tt-detail-watch')).not.toBeEmpty()
  await dialog.getByTestId('tt-tab-benches').click()
  const rows = dialog.getByTestId('tt-fixture-row')
  const count = await rows.count()
  expect(count).toBeGreaterThanOrEqual(16)
  await expect(dialog.getByTestId('tt-count-benches')).toHaveText(String(count))
  await expect(dialog.locator('[data-group]')).toHaveCount(5)
  await rows.first().click()
  const benchId = await rows.first().getAttribute('data-scenario')
  await expect(detail).toHaveAttribute('data-scenario', benchId!)
  await expect(dialog).not.toContainText(benchId!)
})

test('a card is focusable and Enter selects it; the footer Start runs it', { tag: '@setup' }, async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  const dialog = await openDialog(page)
  await dialog.getByTestId('tt-tab-scenarios').click()
  const card = dialog.locator('[data-testid="tt-preset-card"][data-scenario="Small automated"]')
  await card.focus()
  await expect(card).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(card).toHaveAttribute('aria-checked', 'true')
  await expect(dialog.getByTestId('tt-detail-name')).toHaveText('Small terminal')
  // #161: Start lives in the pinned footer, beside the selected scenario's plain name
  const footer = dialog.getByTestId('tt-setup-footer')
  await expect(footer.getByTestId('tt-setup-footer-name')).toHaveText('Small terminal')
  await expect(footer.getByRole('button', { name: 'Start', exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: 'Start', exact: true }).click()
  await expect(dialog).toBeHidden({ timeout: 60_000 })
  await page.waitForFunction(() => (window.__tt!.scene()?.frames ?? 0) > 5, undefined, { timeout: 60_000 })
  expect((await page.evaluate(() => window.__tt!.config()))!.name).toBe('Small automated')
  expect(errors).toEqual([])
})

test('seed and start date live under Advanced and still apply', { tag: '@setup' }, async ({ page }) => {
  const dialog = await openDialog(page)
  await expect(dialog.locator('input[name="seed"]')).toBeHidden()
  await openAdvanced(dialog)
  await dialog.locator('input[name="seed"]').fill('4242')
  await pickScenario(dialog, 'Small automated')
  await openAdvanced(dialog)
  await dialog.locator('input[name="seed"]').fill('4242')
  await dialog.getByRole('button', { name: 'Start', exact: true }).click()
  await expect(dialog).toBeHidden({ timeout: 60_000 })
  // The run's choice is remembered: the reopened dialog shows the seed the run started with.
  await page.getByRole('button', { name: /new scenario/i }).click()
  await openAdvanced(dialog)
  await expect(dialog.locator('input[name="seed"]')).toHaveValue('4242')
})

test('the plan preview follows the counts and an impossible configuration cannot start', { tag: '@setup' }, async ({ page }) => {
  const dialog = await openDialog(page)
  await pickScenario(dialog, 'TTI Algeciras baseline')
  await openSetupTab(dialog, 'yard')
  await dialog.locator('input[name="stsCount"]').fill('10')
  await expect(dialog.locator('[data-testid^="tt-plan-sts-"]')).toHaveCount(10)
  await dialog.locator('input[name="yard-blocks"]').fill('12')
  await dialog.locator('input[name="yard-blocks"]').dispatchEvent('change')
  await expect(dialog.locator('[data-testid^="tt-plan-block-"]')).toHaveCount(12)
  // 16 blocks need 496 m of frontage: a 400 m quay is an error and Start is disabled
  await dialog.locator('input[name="yard-blocks"]').fill('16')
  await dialog.locator('input[name="yard-blocks"]').dispatchEvent('change')
  await dialog.locator('input[name="quayLength"]').fill('400')
  await expect(dialog.getByText('16 blocks need 496 m of frontage; the quay is 400 m')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Start', exact: true })).toBeDisabled()
  await dialog.locator('input[name="quayLength"]').fill('850')
  await expect(dialog.getByRole('button', { name: 'Start', exact: true })).toBeEnabled()
})

test('the STS cycle readout follows the kinematics', { tag: '@setup' }, async ({ page }) => {
  const dialog = await openDialog(page)
  await pickScenario(dialog, 'TTI Algeciras baseline')
  await openSetupTab(dialog, 'yard')
  const readout = dialog.getByTestId('tt-sts-readout')
  const before = await readout.textContent()
  await dialog.locator('input[name="sts-v-trolley"]').fill('1')
  await expect(readout).not.toHaveText(before ?? '')
})

test('the decision-point settings are exposed', { tag: '@setup' }, async ({ page }) => {
  const dialog = await openDialog(page)
  await pickScenario(dialog, 'Small automated')
  await openAdvanced(dialog)
  await dialog.getByTestId('tt-decisions-details').locator('> summary').click()
  await expect(dialog.getByTestId('tt-async-pause')).toBeVisible()
  await expect(dialog.getByTestId('tt-dp-stsGroundPosition').locator('select').first()).toBeVisible()
  // a refused tuning number in a folded part: only a real browser unfolds it and goes to the field (#652)
  await dialog.locator('select[name="dp-strategy-shcDispatch"]').selectOption('paired-dual-cycle')
  const tuning = dialog.getByTestId('tt-tuning-shcDispatch')
  const distance = tuning.locator('input')
  await tuning.locator('summary').click()
  await distance.fill('-1')
  await tuning.locator('summary').click()
  await expect(distance).toBeHidden()
  await dialog.getByRole('button', { name: 'Start', exact: true }).click()
  await expect(distance).toBeFocused()
})

test('two strategies are compared in a worker of their own', { tag: '@setup' }, async ({ page }) => {
  const dialog = await openDialog(page)
  await openAdvanced(dialog)
  await dialog.getByTestId('tt-decisions-details').locator('> summary').click()
  await dialog.getByTestId('tt-setup-compare').click()
  const compare = page.getByTestId('tt-compare')
  await compare.locator('[name=compare-scenario]').selectOption('shc-paired-dual-cycle')
  await compare.locator('[name=compare-challenger]').selectOption('paired-dual-cycle')
  // a long run that is stopped, then a short one: the stopped worker must not answer into it
  await compare.locator('[name=compare-measured]').fill('100')
  await compare.getByTestId('tt-compare-start').click()
  await compare.getByTestId('tt-compare-cancel').click()
  await compare.locator('[name=compare-seeds]').fill('1, 2')
  await compare.locator('[name=compare-warm-up]').fill('0')
  await compare.locator('[name=compare-measured]').fill('1')
  await compare.getByTestId('tt-compare-start').click()
  await expect(compare.getByTestId('tt-compare-measures')).toBeVisible()
  await expect(compare.getByTestId('tt-compare-pairs').locator('tbody tr')).toHaveCount(2)
  await expect(compare.locator('.note')).toHaveText(['', ''])
})

test('the shuttle challenge gets its target and scores a try in the background', { tag: '@setup' }, async ({ page }) => {
  await openTwin(page)
  await page.getByTestId('tt-home-challenge').click()
  const challenge = page.getByTestId('tt-challenge')
  await expect(challenge.getByTestId('tt-challenge-target').locator('li')).toHaveCount(3)
  await challenge.locator('[name=challenge-strategy]').selectOption('chained-nearest')
  await challenge.getByTestId('tt-challenge-try').click()
  // the baseline against itself: a draw, whatever the figures are
  await expect(challenge.getByTestId('tt-challenge-verdict')).toHaveAttribute('data-verdict', 'draw')
})

test('two event logs are read and compared in the background', { tag: '@setup' }, async ({ page }) => {
  await openTwin(page)
  await page.getByTestId('tt-home-log-compare').click()
  const logs = page.getByTestId('tt-logs')
  const file = (seed: number) => ({
    name: `${seed}.json`,
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify([{ id: 0, seq: 0, t: 0, type: 'ScenarioStarted', causedBy: null, subjects: {}, payload: { scenario: 'x', seed } }])),
  })
  await logs.getByTestId('tt-logs-file-a').setInputFiles(file(1))
  await logs.getByTestId('tt-logs-file-b').setInputFiles(file(2))
  await logs.getByTestId('tt-logs-start').click()
  await expect(logs.getByTestId('tt-logs-finding')).toHaveAttribute('data-kind', 'boundary')
})

test('the TTI preset runs in the browser', { tag: '@setup' }, async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  const dialog = await openDialog(page)
  await pickScenario(dialog, 'TTI Algeciras baseline')
  await dialog.getByRole('button', { name: 'Start', exact: true }).click()
  await expect(dialog).toBeHidden({ timeout: 60_000 })
  await page.waitForFunction(() => (window.__tt!.scene()?.frames ?? 0) > 5, undefined, { timeout: 60_000 })
  await page.evaluate(() => window.__tt!.runTo(1800))
  const state = await page.evaluate(() => window.__tt!.sceneState())
  expect(Object.keys(state?.ascs ?? {})).toHaveLength(32)
  expect(errors).toEqual([])
})
