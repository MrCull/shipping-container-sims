/**
 * #118 browser smoke tests: the shared volume control sits top-right in Terminal Twin (the old Sound button is
 * gone), volume and mute persist across a reload and carry to another sim, and the FPS chip shows, takes
 * threshold colours, toggles the perf panel, and is hidden when WebGL fails. Run with `pnpm run test:smoke`.
 */
import { type Page } from '@playwright/test'
import { expect, test } from './twinTest'
import type {} from '../../dev/devApi' // window.__tt typing
import { openTwin } from './openTwin'

// Fresh page (#329): volume and mute persist across a reload and another sim, and one spec stubs audio with addInitScript.
test.use({ fresh: true })

/** Terminal Twin opens with the sound on for the visit; make sure of it, since these specs are about the volume. */
async function unmute(page: Page): Promise<void> {
  const speaker = page.getByTestId('audio-button')
  if ((await speaker.getAttribute('aria-pressed')) === 'true') await speaker.click()
  await expect(speaker).toHaveAttribute('aria-pressed', 'false')
}

async function open(page: Page): Promise<void> {
  await openTwin(page, { scenario: 'tracer-1sts-10-boxes' })
  await page.waitForFunction(() => (window.__tt!.scene()?.frames ?? 0) > 3)
  await unmute(page)
}

async function setVolume(page: Page, percent: number): Promise<void> {
  await page.getByTestId('audio-volume').fill(String(percent))
}

test('Terminal Twin shows the shared volume control top-right, with no Sound button of its own', { tag: '@shell' }, async ({ page }) => {
  await open(page)
  await expect(page.getByTestId('tt-sound-toggle')).toHaveCount(0)
  const button = page.getByTestId('audio-button')
  await expect(button).toBeVisible()
  const box = (await button.boundingBox())!
  expect(box.x).toBeGreaterThan(1280 - 120)
  expect(box.y).toBeLessThan(80)
  await expect(page.getByTestId('tt-fps-chip')).toBeVisible()
})

test('volume and mute drive Terminal Twin playback level, and survive a reload and another sim', { tag: '@shell' }, async ({ page }) => {
  await open(page)
  expect((await page.evaluate(() => window.__tt!.atmosphere())).soundGain).toBeCloseTo(0.4)
  await page.getByTestId('audio-menu-button').click()
  await expect(page.getByTestId('audio-volume')).toHaveValue('40')
  await setVolume(page, 75)
  await expect(page.getByTestId('audio-volume-label')).toHaveText('75%')
  expect((await page.evaluate(() => window.__tt!.atmosphere())).soundGain).toBeCloseTo(0.75)
  await page.getByTestId('audio-button').click()
  expect((await page.evaluate(() => window.__tt!.atmosphere())).soundGain).toBe(0)

  await page.reload()
  await page.waitForFunction(() => !!window.__tt)
  // a reload is a new entry: the sound is on for the visit, and the stored mute stays for the other sims
  await expect(page.getByTestId('audio-button')).toHaveAttribute('aria-pressed', 'false')
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('shipping-container-sims') ?? '{}').global?.soundMuted)).toBe(true)
  await page.getByTestId('audio-menu-button').click()
  await expect(page.getByTestId('audio-volume')).toHaveValue('75')

  // carries across sims: the same setting shows in Container Stack
  await page.goto('/sim/container-stack')
  await expect(page.getByTestId('audio-button')).toHaveAttribute('aria-pressed', 'true')
  await page.getByTestId('audio-menu-button').click()
  await expect(page.getByTestId('audio-volume')).toHaveValue('75')
  // moving the slider up from a mute unmutes
  await setVolume(page, 20)
  await expect(page.getByTestId('audio-button')).toHaveAttribute('aria-pressed', 'false')

  await openTwin(page, { scenario: 'tracer-1sts-10-boxes' })
  // entering Terminal Twin turns the sound on at the 20% volume
  await expect(page.getByTestId('audio-button')).toHaveAttribute('aria-pressed', 'false')
  expect((await page.evaluate(() => window.__tt!.atmosphere())).soundGain).toBeCloseTo(0.2)
})

async function speakerClickAndSlider(page: Page): Promise<void> {
  const speaker = page.getByTestId('audio-button')
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('shipping-container-sims') ?? '{}').global?.soundMuted)
  await expect(speaker).toHaveAttribute('aria-pressed', 'false')
  await speaker.click()
  await expect(speaker).toHaveAttribute('aria-pressed', 'true')
  await expect(speaker).toContainText('🔇')
  expect(await stored()).toBe(true)
  await expect(page.getByTestId('audio-popover')).toHaveCount(0)
  await page.getByTestId('audio-menu-button').click()
  await expect(page.getByTestId('audio-popover')).toBeVisible()
  await page.getByTestId('audio-volume').fill('30')
  await expect(speaker).toHaveAttribute('aria-pressed', 'false')
  expect(await stored()).toBe(false)
  await speaker.click()
  await expect(speaker).toHaveAttribute('aria-pressed', 'true')
  await speaker.click()
  await expect(speaker).toHaveAttribute('aria-pressed', 'false')
}

test('speaker click mutes on the first click, the arrow opens the slider, and the slider unmutes (Terminal Twin)', { tag: '@shell' }, async ({ page }) => {
  await open(page)
  await speakerClickAndSlider(page)
  expect((await page.evaluate(() => window.__tt!.atmosphere())).soundGain).toBeCloseTo(0.3)
  await page.keyboard.press('Escape')
  await page.getByTestId('audio-button').click()
  expect((await page.evaluate(() => window.__tt!.atmosphere())).soundGain).toBe(0)
})

test('speaker click mutes on the first click, the arrow opens the slider, and the slider unmutes (Container Stack)', { tag: '@shell' }, async ({ page }) => {
  await page.goto('/sim/container-stack')
  await speakerClickAndSlider(page)
})

test('both audio buttons are labelled and reachable by Tab', { tag: '@shell' }, async ({ page }) => {
  await open(page)
  await expect(page.getByRole('button', { name: 'Mute' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Volume' })).toBeVisible()
  await page.getByTestId('audio-button').focus()
  await page.keyboard.press('Tab')
  await expect(page.getByTestId('audio-menu-button')).toBeFocused()
})

test('the FPS chip shows a live rate, and clicking it opens and closes the perf panel (P still works)', { tag: '@shell' }, async ({ page }) => {
  await open(page)
  const chip = page.getByTestId('tt-fps-chip')
  await expect(chip).toContainText(/\d+\s*FPS/)
  await expect(page.getByTestId('tt-perf-overlay')).toHaveCount(0)
  await chip.click()
  await expect(page.getByTestId('tt-perf-overlay')).toBeVisible()
  await chip.click()
  await expect(page.getByTestId('tt-perf-overlay')).toHaveCount(0)
  await page.keyboard.press('p')
  await expect(page.getByTestId('tt-perf-overlay')).toBeVisible()
})

test('the FPS chip turns amber below 30 fps and red below 20 under load', { tag: '@shell' }, async ({ page }) => {
  await open(page)
  const chip = page.getByTestId('tt-fps-chip')
  // Busy-wait every frame: the meter reports the real (low) rate.
  await page.evaluate(() => window.__tt!.setFrameLoad(80))
  await expect(chip).toHaveAttribute('data-severity', 'bad')
  await page.evaluate(() => window.__tt!.setFrameLoad(28))
  await expect(chip).toHaveAttribute('data-severity', /warn|bad/)
  await page.evaluate(() => window.__tt!.setFrameLoad(0))
})

test('the FPS chip is hidden when WebGL fails', { tag: '@shell' }, async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      if (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') return null
      return (original as (...a: unknown[]) => unknown).call(this, type, ...rest)
    } as typeof original
  })
  await openTwin(page)
  await expect(page.getByText(/webgl/i).first()).toBeVisible()
  await expect(page.getByTestId('tt-fps-chip')).toHaveCount(0)
})
