/** A vessel sails in to its berth and out again (`modules/vesselPassage.ts`): drawing only, engine times untouched. */
import { describe, expect, it } from 'vitest'
import { headlessScene } from '../cli/headlessScene'
import { mooringPose, unmooringPose } from '../modules/vesselPassage'

const BEAM = 62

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
      expect(prev).toEqual({ x: 300, z: 0, lines: 1 })
    }
  })

  it('lets go, comes off the quay before going ahead, and keeps going when the departure is held up', () => {
    let prev = unmooringPose(300, 0, 1200)
    expect(prev).toEqual({ x: 300, z: 0, lines: 1 })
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
      expect(late.b.x - early.b.x).toBeCloseTo(late.v.x - early.v.x, 6)
      expect(late.b.z - early.b.z).toBeCloseTo(-early.v.zOffset, 6)
    } finally {
      s.dispose()
    }
  })
})
