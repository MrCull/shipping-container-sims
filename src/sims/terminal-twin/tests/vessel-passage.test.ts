/** A vessel sails in to its berth and out again (`modules/vesselPassage.ts`): drawing only, engine times untouched. */
import { describe, expect, it } from 'vitest'
import { headlessScene } from '../cli/headlessScene'
import { vesselMiddle } from '../modules/sceneModel'
import { mooringPose, unmooringPose } from '../modules/vesselPassage'

const BEAM = 62
const LENGTH = 400

describe('vessel passage', () => {
  it('comes ahead all the way in, clear of its neighbours until abreast of the berth, then gets its lines out', () => {
    for (const from of [null, { x: -650, z: -700 }]) {
      let prev = mooringPose(300, 0, 1800, from)
      expect(prev.z).toBe(-700)
      for (let s = 1; s <= 1800; s++) {
        const p = mooringPose(300, s, 1800, from)
        expect(p.x).toBeGreaterThanOrEqual(prev.x)
        expect(p.z).toBeGreaterThanOrEqual(prev.z)
        expect(Math.hypot(p.x - prev.x, p.z - prev.z)).toBeLessThan(6) // no jump
        if (p.z > -BEAM) expect(p.x).toBeCloseTo(300, 6)
        if (p.lines > 0) expect(p.z).toBe(0)
        prev = p
      }
      expect(prev).toEqual({ x: 300, z: 0, lines: 1, yaw: 0 })
    }
  })

  it('points the bow along the track while under way, in and out, and keeps both ends clear of the neighbours as she turns', () => {
    const inward = (s: number) => mooringPose(300, s, 1800, { x: -650, z: -700 })
    const outward = (s: number) => unmooringPose(300, s, 1200)
    for (const [pose, from, to] of [[inward, 20, 280], [outward, 800, 1400]] as const) {
      for (let s = from; s <= to; s++) {
        const [a, b] = [pose(s - 0.5), pose(s + 0.5)]
        expect(pose(s).yaw).toBeCloseTo(-Math.atan2(b.z - a.z, b.x - a.x), 2)
      }
    }
    for (const pose of [inward, outward]) {
      let yaw = pose(0).yaw
      for (let s = 0; s <= 1500; s++) {
        const p = pose(s)
        expect(Math.abs(p.yaw - yaw)).toBeLessThan(0.012) // no jump
        // the corner of the hull nearest the quay stays outside the ships alongside, until she is abreast of her own berth
        if (Math.abs(p.yaw) > 0.01) expect(p.z - BEAM / 2 + (LENGTH / 2) * Math.abs(Math.sin(p.yaw)) + (BEAM / 2) * Math.cos(p.yaw)).toBeLessThan(-BEAM)
        yaw = p.yaw
      }
    }
  })

  it('lets go, comes off the quay before going ahead, and keeps going when the departure is held up', () => {
    let prev = unmooringPose(300, 0, 1200)
    expect(prev).toEqual({ x: 300, z: 0, lines: 1, yaw: 0 })
    for (let s = 1; s <= 1500; s++) {
      const p = unmooringPose(300, s, 1200)
      expect(p.x).toBeGreaterThanOrEqual(prev.x)
      expect(p.z).toBeLessThanOrEqual(prev.z)
      expect(Math.hypot(p.x - prev.x, p.z - prev.z)).toBeLessThan(6)
      if (p.z > -BEAM) expect(p.x).toBeCloseTo(300, 6)
      if (p.z < 0) expect(p.lines).toBe(0)
      prev = p
    }
    expect(prev.x).toBeGreaterThan(1200)
  })

  it('moves with its boxes: a vessel there from the start opens the run sailing in', async () => {
    const s = await headlessScene('tracer-1sts-10-boxes')
    try {
      // this fixture moors in 60 s
      const model = s.controller.model!
      const id = model.vesselIds[0]
      await s.runTo(58)
      const box = model.containerIds.find((c) => model.containerPose(c, 5))!
      const [early, late] = [5, 58].map((t) => ({ v: model.vesselPlacement(id, t)!, b: model.containerPose(box, t)! }))
      expect(early.v.zOffset).toBeLessThan(-100)
      expect(late.v).toMatchObject({ zOffset: 0, status: 'mooring' })
      expect(early.b.yaw).toBe(early.v.yaw)
      expect(early.v.yaw).toBeLessThan(-0.1)
      // the box keeps its place aboard: the same way from the middle of the hull, turned with it
      const aboard = ({ v, b }: typeof early) => {
        const m = vesselMiddle(v, model.vesselSpec(id))
        const [dx, dz, c, s] = [b.x - m.x, b.z - m.z, Math.cos(v.yaw), Math.sin(v.yaw)]
        return [dx * c - dz * s, dx * s + dz * c]
      }
      aboard(early).forEach((d, i) => expect(d).toBeCloseTo(aboard(late)[i], 6))
    } finally {
      s.dispose()
    }
  })
})
