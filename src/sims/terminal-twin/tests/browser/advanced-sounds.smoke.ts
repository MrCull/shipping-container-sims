import { expect, test } from './twinTest'
import type {} from '../../dev/devApi'
import { openTwin } from './openTwin'

// A saved sample selection must survive a page reload without leaking to another test.
test.use({ fresh: true })

test('trucks alone by default, preview a disabled sample and remember the selection', { tag: '@equipment' }, async ({ page }) => {
  await openTwin(page, { scenario: 'landside-morning-peak' })
  const open = page.getByRole('button', { name: 'Advanced sounds' })
  await open.click()
  const panel = page.getByRole('dialog', { name: 'Advanced sounds' })
  await expect(panel.getByRole('checkbox')).toHaveCount(11)
  await expect(panel.getByRole('checkbox', { checked: true })).toHaveCount(2)
  await expect(panel.getByRole('checkbox', { name: 'Truck · idle' })).toBeChecked()
  await expect(panel.getByRole('checkbox', { name: 'Truck · driving' })).toBeChecked()
  await panel.getByText('Unmute to listen').click()
  await panel.getByRole('button', { name: 'Play Harbour ambience' }).click()
  await panel.getByRole('button', { name: 'Stop Harbour ambience' }).click()
  const harbour = panel.getByRole('checkbox', { name: 'Harbour ambience' })
  await expect(harbour).not.toBeChecked()
  await harbour.check()
  const voices = () => page.evaluate(() => window.__tt!.atmosphere().positional.voices.map(v => v.key))
  await expect.poll(voices).toContain('harbourAmbience:harbour')
  await panel.getByText('Trucks only').click()
  await expect.poll(voices).not.toContain('harbourAmbience:harbour')
  await panel.getByText('Disable all').click()
  await page.reload()
  await open.click()
  await expect(panel.getByRole('checkbox', { checked: true })).toHaveCount(0)
})

test('moving the camera away quiets a real truck and mute stops it', { tag: '@equipment' }, async ({ page }) => {
  await openTwin(page, { scenario: 'landside-morning-peak' })
  await page.getByTestId('audio-button').click()
  await page.evaluate(() => {
    window.__tt!.pause()
    window.__tt!.followNextTruck()
    window.__tt!.runUntil({ eventType: 'TruckArrived' })
  })
  await expect.poll(() => page.evaluate(() => window.__tt!.ui().following)).toBe(true)
  const id = await page.evaluate(() => window.__tt!.ui().selectedId!)
  await page.evaluate(truck => {
    window.__tt!.setSpeed(1)
    window.__tt!.cameraTo(truck, 35)
    window.__tt!.play()
  }, id)
  const gain = () => page.evaluate(truck => window.__tt!.atmosphere().positional.voices.find(v => v.key.endsWith(':' + truck))?.gain ?? 0, id)
  await expect.poll(gain, { timeout: 15000 }).toBeGreaterThan(0.1)
  await page.evaluate(() => window.__tt!.viewPreset('overview'))
  await expect.poll(gain).toBeLessThan(0.1)
  await page.evaluate(truck => window.__tt!.cameraTo(truck, 35), id)
  await expect.poll(gain).toBeGreaterThan(0.1)
  await page.getByTestId('audio-button').click()
  await expect.poll(gain).toBe(0)
})
