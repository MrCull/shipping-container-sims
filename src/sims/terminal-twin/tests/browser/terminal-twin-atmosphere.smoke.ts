/**
 * Atmosphere and polish (TT-21): day/night, daylight lock, backdrops, sound, departure banner.
 * Seam: UI + dev API `window.__tt` (`__tt.atmosphere()`). Lighting mode per sim hour, night lights and the daylight
 * lock's effect are Node tests on the headless scene (`tests/headless-scene-yard.test.ts`, #336); this spec keeps the
 * toggle's wiring. Run with `pnpm run test:smoke`.
 */
import { type Page } from '@playwright/test'
import { expect, test } from './twinTest'
import type {} from '../../dev/devApi' // window.__tt typing
import { openTwin, type OpenTwinOptions } from './openTwin'
import { openHudMenu } from './hudMenus'

const TRACER = 'tracer-1sts-10-boxes'

test.use({ timezoneId: 'UTC' })
// Fresh page: the time zone is a browser-context option, and addInitScript would stay on a shared page (#329).
test.use({ fresh: true })

/** Count every `new Audio(...)` the page makes (a muted shared control means none are made). */
async function spyOnAudio(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __audioCreated: number; Audio: unknown }
    w.__audioCreated = 0
    ;(w as unknown as { __audioVolumes: number[] }).__audioVolumes = []
    w.Audio = class {
      volume = 1
      constructor() {
        w.__audioCreated++
      }
      play() {
        ;(w as unknown as { __audioVolumes: number[] }).__audioVolumes.push(this.volume)
        return Promise.resolve()
      }
      pause() {}
    }
  })
}

async function open(page: Page, name: string, startDateTime: string, options: Omit<OpenTwinOptions, 'scenario' | 'load'> = {}): Promise<void> {
  await openTwin(page, { ...options, scenario: name, load: { startDateTime } })
  await page.waitForFunction(() => window.__tt!.atmosphere().scene !== null)
}

const atmosphere = (page: Page) => page.evaluate(() => window.__tt!.atmosphere())

/** Every launch starts in daylight (#171): switch the lock off so the sun follows the clock. */
async function followClock(page: Page): Promise<void> {
  if ((await atmosphere(page)).lockDaylight) {
    await openHudMenu(page, 'display')
    await page.getByTestId('tt-daylight-toggle').click()
  }
  await expect.poll(async () => (await atmosphere(page)).lockDaylight).toBe(false)
}

test('every launch starts in daylight at 02:00; the toggle lets night fall for that run only', { tag: '@yard' }, async ({ page }) => {
  await open(page, TRACER, '2026-10-26T02:00:00.000Z', { quality: 'high' }) // day shadows are a High (and Medium) feature
  expect((await atmosphere(page)).lockDaylight).toBe(true)
  await expect.poll(async () => (await atmosphere(page)).scene?.mode).toBe('day')
  expect((await atmosphere(page)).scene).toMatchObject({ shadows: true, masts: 0 })

  await openHudMenu(page, 'display')
  await page.getByTestId('tt-daylight-toggle').click()
  await expect.poll(async () => (await atmosphere(page)).scene?.mode).toBe('night')

  await open(page, TRACER, '2026-10-26T02:00:00.000Z', { quality: 'high' })
  expect((await atmosphere(page)).lockDaylight).toBe(true)
  await expect.poll(async () => (await atmosphere(page)).scene?.mode).toBe('day')
})

test('night mode costs no more draw calls than day', { tag: '@yard' }, async ({ page }) => {
  const calls = async (start: string): Promise<number> => {
    await open(page, TRACER, start, { quality: 'high' }) // High draws the day's shadow pass that night mode drops
    await followClock(page)
    await page.evaluate(() => window.__tt!.runTo(300))
    const f0 = (await page.evaluate(() => window.__tt!.scene()))!.frames
    await page.waitForFunction((n) => window.__tt!.scene()!.frames > n + 2, f0)
    return (await page.evaluate(() => window.__tt!.renderOnce()))!.calls // render is off: draw one frame to count its draw calls
  }
  const day = await calls('2026-10-26T13:00:00.000Z')
  const night = await calls('2026-10-26T01:00:00.000Z')
  // no shadow pass at night, plus two glow draws
  expect(night).toBeLessThanOrEqual(day + 2)
})

test('the Algeciras backdrop shows for the TTI preset only', { tag: '@yard' }, async ({ page }) => {
  await open(page, 'TTI Algeciras baseline', '2026-10-26T13:00:00.000Z')
  let a = await atmosphere(page)
  expect(a.scene!.backdrop.kind).toBe('tti')
  expect(a.scene!.backdrop.parts).toEqual(expect.arrayContaining(['rock', 'hills', 'northQuay']))

  await open(page, 'Small automated', '2026-10-26T13:00:00.000Z')
  a = await atmosphere(page)
  expect(a.scene!.backdrop.kind).toBe('generic')
  expect(a.scene!.backdrop.parts).not.toContain('rock')
})

const audioCreated = (page: Page) => page.evaluate(() => (window as unknown as { __audioCreated: number }).__audioCreated)

test('a global mute set elsewhere is lifted for the visit, without writing the stored mute', { tag: '@yard' }, async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem('shipping-container-sims', JSON.stringify({ version: 1, global: { soundMuted: true, godModeEnabled: false, volume: 0.4 }, sims: {} }))
  })
  await open(page, TRACER, '2026-10-26T13:00:00.000Z')
  expect((await atmosphere(page)).soundGain).toBeCloseTo(0.4)
  await expect(page.getByTestId('audio-button')).toHaveAttribute('aria-pressed', 'false')
  const stored = await page.evaluate(() => JSON.parse(window.localStorage.getItem('shipping-container-sims') ?? '{}').global?.soundMuted)
  expect(stored).toBe(true)
})

test('muting inside: nothing plays, no audio is created', { tag: '@yard' }, async ({ page }) => {
  await spyOnAudio(page)
  await open(page, TRACER, '2026-10-26T13:00:00.000Z')
  await page.getByTestId('audio-button').click()
  await page.evaluate(() => window.__tt!.setSpeed(60))
  await page.evaluate(() => window.__tt!.play())
  await page.waitForFunction(() => window.__tt!.clock().displayTime > 400)
  expect((await atmosphere(page)).soundGain).toBe(0)
  expect((await atmosphere(page)).sound.played).toBe(0)
  expect(await audioCreated(page)).toBe(0)
})

test('entering turns the sound on, and cues play at the master volume', { tag: '@yard' }, async ({ page }) => {
  await spyOnAudio(page)
  await open(page, TRACER, '2026-10-26T13:00:00.000Z')
  await expect(page.getByTestId('audio-button')).toHaveAttribute('aria-pressed', 'false')
  await page.getByTestId('audio-menu-button').click()
  await page.getByRole('button', { name: 'Advanced sounds' }).click()
  await page.getByRole('button', { name: 'Disable all' }).click()
  await page.getByRole('checkbox', { name: 'Container · landed cue' }).check()
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  expect((await atmosphere(page)).soundGain).toBeCloseTo(0.4)
  await page.evaluate(() => window.__tt!.setSpeed(10))
  await page.evaluate(() => window.__tt!.play())
  await page.waitForFunction(() => window.__tt!.atmosphere().sound.recent.some((s) => s.kind === 'landed'))
  const first = (await atmosphere(page)).sound.recent.map((s) => s.kind)
  expect(first).toContain('landed')
  expect(await audioCreated(page)).toBeGreaterThan(0)
  // landings play at 0.35 x the master gain, horns and the chime at 0.5 x
  const volumes = await page.evaluate(() => (window as unknown as { __audioVolumes: number[] }).__audioVolumes)
  for (const v of volumes) expect([0.35 * 0.4, 0.5 * 0.4].some((e) => Math.abs(v - e) < 0.005)).toBe(true)

  // x600 on a busy preset: many landings per real second would play without the throttle
  await open(page, 'Small automated', '2026-10-26T13:00:00.000Z')
  const before = (await atmosphere(page)).sound.played
  await page.evaluate(() => window.__tt!.setSpeed(600))
  await page.evaluate(() => window.__tt!.play())
  const t0 = Date.now()
  await page.waitForTimeout(6000)
  const seconds = (Date.now() - t0) / 1000
  const a = await atmosphere(page)
  const landed = a.sound.recent.filter((s) => s.kind === 'landed').length
  expect(landed).toBeLessThanOrEqual(Math.ceil(seconds / 2.5) + 1)
  expect(a.sound.played - before).toBeLessThanOrEqual(Math.ceil(seconds / 2.5) + 3)
})

test('leaving keeps the stored sound choice untouched', { tag: '@yard' }, async ({ page }) => {
  await open(page, TRACER, '2026-10-26T13:00:00.000Z')
  expect((await atmosphere(page)).soundGain).toBeCloseTo(0.4)
  await page.locator('.back-btn').click()
  await page.getByTestId('leave-sim-go').click()
  await page.waitForURL((url) => url.pathname === '/')
  // the entry unmute is a hold: nothing is written to storage
  const stored = await page.evaluate(() => JSON.parse(window.localStorage.getItem('shipping-container-sims') ?? '{}').global?.soundMuted)
  expect(stored === undefined || stored === false).toBe(true)
})

test('a departure shows a banner that does not block clicks', { tag: '@yard' }, async ({ page }) => {
  await open(page, TRACER, '2026-10-26T13:00:00.000Z')
  await page.evaluate(() => window.__tt!.setSpeed(60))
  await page.evaluate(() => window.__tt!.play())
  const banner = page.getByTestId('tt-departure-banner')
  await expect(banner).toBeVisible({ timeout: 60_000 })
  expect((await atmosphere(page)).banner?.kind).toBe('departure')
  expect(await banner.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe('none')
  // clicks go through it: the element at its centre is not the banner
  const blocked = await banner.evaluate((el) => {
    const r = el.getBoundingClientRect()
    return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === el
  })
  expect(blocked).toBe(false)
})

test('sky reflections are built once per lighting mode, never per frame, and Low keeps them (#248)', { tag: '@yard' }, async ({ page }) => {
  await open(page, TRACER, '2026-10-26T13:00:00.000Z')
  await page.evaluate(() => window.__tt!.setQuality('high'))
  await expect.poll(async () => (await atmosphere(page)).scene?.environment).toBe(true)
  expect((await atmosphere(page)).scene!.environmentBuilds).toBe(1)
  // many frames later nothing was rebuilt
  const f0 = (await page.evaluate(() => window.__tt!.scene()))!.frames
  await page.waitForFunction((n) => window.__tt!.scene()!.frames > n + 20, f0)
  expect((await atmosphere(page)).scene!.environmentBuilds).toBe(1)

  // Low keeps the same day environment (it once dropped it and the scene went dark); Medium reuses it too (no rebuild)
  await page.evaluate(() => window.__tt!.setQuality('low'))
  await expect.poll(async () => (await atmosphere(page)).scene?.environment).toBe(true)
  await page.evaluate(() => window.__tt!.setQuality('medium'))
  await expect.poll(async () => (await atmosphere(page)).scene?.environment).toBe(true)
  expect((await atmosphere(page)).scene!.environmentBuilds).toBe(1)
})

test('the sky environment follows night: one more build, no shadow pass (#248)', { tag: '@yard' }, async ({ page }) => {
  await open(page, TRACER, '2026-10-26T02:00:00.000Z')
  await page.evaluate(() => window.__tt!.setQuality('high'))
  await expect.poll(async () => (await atmosphere(page)).scene?.environment).toBe(true)
  expect((await atmosphere(page)).scene!.mode).toBe('day') // every launch starts locked to daylight
  await followClock(page)
  await expect.poll(async () => (await atmosphere(page)).scene?.mode).toBe('night')
  const a = (await atmosphere(page)).scene!
  expect(a.environment).toBe(true)
  expect(a.environmentBuilds).toBe(2) // day, then night
})
