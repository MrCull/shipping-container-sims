/** What a moving ship does to the water (`modules/vesselWake.ts`): where the patch lies and when it is there; its look is checked by eye. */
import { describe, expect, it } from 'vitest'
import { headlessScene } from '../cli/headlessScene'
import { createSkyUniforms } from '../modules/skyDome'
import { mooringPose, unmooringPose } from '../modules/vesselPassage'
import { WAKE_AGE_S, WAKE_VERTICES, wakeGeometry, wakeIndex, type WakeGeometry, type WakePlacement } from '../modules/vesselWake'
import { createWakeMaterial, createWaterMaterial } from '../modules/water'
import { vesselMiddle } from '../modules/sceneModel'
import { QUAY_ABOVE_WATER_M } from '../scenario/vesselClasses'

const HULL = { loaM: 366, beamM: 48.2 }
/** A point on her centreline, metres forward of her middle. */
const onCentreline = (p: WakePlacement, forward: number) => {
  const middle = vesselMiddle(p, HULL)
  return { x: middle.x + forward * Math.cos(p.yaw), z: middle.z - forward * Math.sin(p.yaw) }
}
const mooring = (t: number): WakePlacement => {
  const p = mooringPose(300, t, 1800, null)
  return { x: p.x, zOffset: p.z, yaw: p.yaw }
}
const leaving = (t: number): WakePlacement => {
  const p = unmooringPose(300, t, 1200)
  return { x: p.x, zOffset: p.z, yaw: p.yaw }
}

/** The vertices of one part of the patch, each with its place and what it says. */
function part(w: WakeGeometry, kind: 0 | 1 | 2) {
  return Array.from({ length: WAKE_VERTICES }, (_, v) => ({
    x: w.position[v * 3],
    z: w.position[v * 3 + 2],
    flow: [...w.flow.slice(v * 4, v * 4 + 4)],
  })).filter((_, v) => w.kind[v] === kind)
}
const strongest = (w: WakeGeometry, kind: 0 | 1) => Math.max(...part(w, kind).map((p) => p.flow[2]))

describe('the wake of a ship', () => {
  it('runs from the bow and the stern back along the way she came, on the water', () => {
    const t = 200
    const wake = wakeGeometry(HULL, mooring, t)!
    expect([...wake.position.filter((_, i) => i % 3 === 1)].every((y) => Math.abs(y + QUAY_ABOVE_WATER_M) < 1e-6)).toBe(true)
    expect(mooring(t).yaw).toBeLessThan(-0.3) // she is turning in
    for (const [kind, forward] of [[0, HULL.loaM / 2], [1, -0.49 * HULL.loaM]] as const) {
      const middle = part(wake, kind).filter((p) => p.flow[0] === 0)
      expect(middle[0].flow[3]).toBe(0)
      for (const p of middle) {
        const then = onCentreline(mooring(t - p.flow[3]), forward)
        expect(p.x).toBeCloseTo(then.x, 2)
        expect(p.z).toBeCloseTo(then.z, 2)
      }
      expect(strongest(wake, kind)).toBeGreaterThan(0.3)
    }
  })

  it('has nothing left at its far end, so it never stops at an edge', () => {
    for (const kind of [0, 1] as const) {
      const old = part(wakeGeometry(HULL, mooring, 340)!, kind).filter((p) => Math.abs(p.flow[3] - WAKE_AGE_S) < 1e-3)
      expect(old.length).toBeGreaterThan(0)
      for (const p of old) expect(p.flow[2]).toBeCloseTo(0, 5)
    }
  })

  it('washes sideways towards the quay as she is pushed alongside, away from it as she leaves, and then settles', () => {
    const sideways = (at: (t: number) => WakePlacement, t: number) => part(wakeGeometry(HULL, at, t)!, 2)[0].flow[3]
    expect(sideways(mooring, 450)).toBeGreaterThan(0.5)
    expect(sideways(leaving, 480)).toBeLessThan(-0.3)
    expect(sideways(mooring, 700)).toBeLessThan(sideways(mooring, 600))
    expect(wakeGeometry(HULL, mooring, 600 + WAKE_AGE_S + 60)).toBeNull()
  })

  it('is there only for a ship that moves, and outlives one that has left the picture', () => {
    expect(wakeGeometry(HULL, () => ({ x: -650, zOffset: -700, yaw: 0 }), 5000)).toBeNull()
    expect(wakeGeometry(HULL, () => null, 5000)).toBeNull()
    const gone = wakeGeometry(HULL, (t) => (t > 1200 ? null : leaving(t)), 1220)!
    expect(strongest(gone, 1)).toBeGreaterThan(0.3)
    expect(part(gone, 2).every((p) => p.x === 0)).toBe(true) // no hull: nothing round it
  })

  it('faces up wherever it shows', () => {
    const { position, flow, kind } = wakeGeometry(HULL, mooring, 150)!
    const index = wakeIndex()
    expect(Math.max(...index)).toBe(WAKE_VERTICES - 1)
    let down = 0
    for (let i = 0; i < index.length; i += 3) {
      const seen = [0, 1, 2].some((k) => kind[index[i + k]] === 2 || flow[index[i + k] * 4 + 2] > 0.02)
      if (!seen) continue
      const [a, b, c] = [0, 1, 2].map((k) => ({ x: position[index[i + k] * 3], z: position[index[i + k] * 3 + 2] }))
      if ((b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z) < -1e-3) down++
    }
    expect(down).toBe(0)
  })

  it('is drawn with the sea, which pays nothing for it', () => {
    const sky = createSkyUniforms()
    const wake = createWakeMaterial(sky)
    expect(wake.uniforms.surfaceTime).toBe(sky.surfaceTime)
    expect(wake.defines).toHaveProperty('WAKE')
    expect(createWaterMaterial(sky).defines).not.toHaveProperty('WAKE')
  })

  it('comes and goes with the ship in the scene', async () => {
    const s = await headlessScene('tracer-1sts-10-boxes') // moors in 60 s
    try {
      await s.runTo(20)
      s.sceneState()
      expect(s.stats().wakes).toEqual(s.controller.model!.vesselIds)
      await s.runTo(60 + WAKE_AGE_S + 5)
      s.sceneState()
      expect(s.stats().wakes).toEqual([])
    } finally {
      s.dispose()
    }
  })
})
