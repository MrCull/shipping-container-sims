/**
 * Getting close to a container on the ground (modules/surfaceCamera.ts; docs/rendering-3d.md, Camera controls): the wheel
 * from the opening view ends next to the box under the cursor, never inside it; double click goes there in one; a right
 * drag keeps what it grabbed under the cursor. Dev-only `window.__tt` API. Run with `pnpm run test:smoke`.
 */
import { type Page } from '@playwright/test'
import { expect, test } from './twinTest'
import * as THREE from 'three'
import type {} from '../../dev/devApi' // window.__tt typing
import { cameraAtPose } from '../../modules/sceneCamera'
import { openTwin } from './openTwin'

/** A box on the ground that a view from afar, its target left 30 m up in the air, sees with nothing in front; that view is set. */
async function open(page: Page): Promise<{ id: string; centre: THREE.Vector3; at: { x: number; y: number } }> {
  await openTwin(page, { scenario: 'landside-morning-peak' })
  const boxes = await page.evaluate(() => {
    const tt = window.__tt!
    tt.pause()
    return Object.keys(tt.sceneState()!.containers).flatMap((id) => {
      if (!tt.cameraTo(id)) return []
      const { x, y, z } = tt.cameraPose()!.target
      return y < 1.6 ? [{ id, x, y, z }] : []
    })
  })
  for (const { id, x, y, z } of boxes) {
    await page.evaluate((c) => window.__tt!.setCameraPose({ target: { x: c.x + 5, y: 30, z: c.z + 5 }, distance: 160, azimuth: 0.6, polar: 0.8 }), { x, z })
    const at = await page.evaluate((i) => window.__tt!.screenPoint(i), id)
    if (at && (await page.evaluate((p) => window.__tt!.pickAt(p.x, p.y), at)) === id) return { id, centre: new THREE.Vector3(x, y, z), at }
  }
  throw new Error(`none of ${boxes.length} containers on the ground is in plain view`)
}

async function distanceTo(page: Page, centre: THREE.Vector3): Promise<number> {
  const pose = (await page.evaluate(() => window.__tt!.cameraPose()))!
  return cameraAtPose(pose, 1, 1).position.distanceTo(centre)
}

test('the wheel and double click both end next to a container on the ground', { tag: '@camera' }, async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  const { id, centre, at } = await open(page)
  const far = (await page.evaluate(() => window.__tt!.cameraPose()))!
  expect(await distanceTo(page, centre)).toBeGreaterThan(100)

  await page.mouse.move(at.x, at.y)
  for (let i = 0; i < 35; i++) {
    await page.mouse.wheel(0, -100)
    await page.waitForTimeout(20)
  }
  await expect.poll(() => distanceTo(page, centre)).toBeLessThan(10) // a 40 ft box: up to 6 m from its centre to an end
  const near = (await page.evaluate(() => window.__tt!.cameraPose()))!
  expect(cameraAtPose(near, 1, 1).position.y).toBeGreaterThan(1)
  expect(Math.abs(near.polar - far.polar)).toBeLessThan(1e-3)
  expect(await page.evaluate(([x, y]) => window.__tt!.pickAt(x, y), [at.x, at.y] as const)).toBe(id) // still under the cursor: not inside or past it

  await page.evaluate((p) => window.__tt!.setCameraPose(p), far)
  await page.mouse.dblclick(at.x, at.y)
  await expect.poll(() => distanceTo(page, centre)).toBeLessThan(20)
  expect(errors).toEqual([])
})

test('a right drag keeps what it grabbed under the cursor and lets go of follow', { tag: '@camera' }, async ({ page }) => {
  const { id, centre } = await open(page)
  await page.evaluate((c) => window.__tt!.setCameraPose({ target: c, distance: 60, azimuth: 0.6, polar: 1.2 }), { x: centre.x, y: centre.y, z: centre.z })
  await page.evaluate((i) => window.__tt!.select(i), id)
  await page.getByTestId('tt-follow').click()
  await expect.poll(() => page.evaluate(() => window.__tt!.ui().following)).toBe(true)
  const from = (await page.evaluate((i) => window.__tt!.screenPoint(i), id))!
  await page.mouse.move(from.x, from.y)
  await page.mouse.down({ button: 'right' })
  await page.mouse.move(from.x + 60, from.y + 100, { steps: 10 })
  await page.mouse.up({ button: 'right' })
  expect(await page.evaluate(() => window.__tt!.ui().following)).toBe(false)
  const to = (await page.evaluate((i) => window.__tt!.screenPoint(i), id))!
  // the face was grabbed, the centre is measured: a little parallax between the two
  expect(Math.abs(to.x - from.x - 60)).toBeLessThan(15)
  expect(Math.abs(to.y - from.y - 100)).toBeLessThan(15)
})
