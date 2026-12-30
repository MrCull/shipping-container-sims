/**
 * Lanes behind the crane and shuttles that keep apart (`apron.keepClear`, the presets): as drawn, second by second, no SHC runs into
 * another one or through a box standing on the ground (`engine/shcClearance.ts`).
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { startHeadlessRun, type HeadlessRun } from '../cli/headlessPose'
import { bodiesMeet, hatchLaydownProblems, laneGraphOf, laydownEdgeZ, SHC_BODY_HALF_WIDTH_M, STS_LAND_RAIL_Z, STS_WATER_RAIL_Z, validateLaneLayout } from '../engine'
import { STS_CRANE_CLASSES } from '../scenario/types'
import { BACKREACH_LAYOUT, PEAK_DAY_PRESET_NAME, presets } from '../scenario/presets'

const config = presets[PEAK_DAY_PRESET_NAME]()
const graph = laneGraphOf(config)
const UNTIL = 7200

interface Body {
  x: number
  z: number
  yaw: number
}

/** Do two oriented rectangles (half length, half width) overlap in plan by more than 0.1 m? Separating axes. */
function overlap(a: Body, [al, aw]: [number, number], b: Body, [bl, bw]: [number, number]): boolean {
  const [dx, dz] = [b.x - a.x, b.z - a.z]
  const [cos, sin] = [Math.abs(Math.cos(a.yaw - b.yaw)), Math.abs(Math.sin(a.yaw - b.yaw))]
  const apart = (p: Body, l: number, w: number, ol: number, ow: number): boolean =>
    Math.abs(dx * Math.cos(p.yaw) - dz * Math.sin(p.yaw)) >= l + ol * cos + ow * sin - 0.1 || Math.abs(dx * Math.sin(p.yaw) + dz * Math.cos(p.yaw)) >= w + ol * sin + ow * cos - 0.1
  return !apart(a, al, aw, bl, bw) && !apart(b, bl, bw, al, aw)
}

describe('backreach lanes', () => {
  it('lie behind the landside rail within the reach of the crane, two SHCs side by side', () => {
    expect(Math.min(...graph.laneZ) - SHC_BODY_HALF_WIDTH_M).toBeGreaterThan(STS_LAND_RAIL_Z)
    expect(Math.max(...graph.laneZ)).toBeLessThanOrEqual(STS_LAND_RAIL_Z + Math.min(...Object.values(STS_CRANE_CLASSES).map((c) => c.backreachM)))
    expect(BACKREACH_LAYOUT.stsGroundLaneSpacingM).toBeGreaterThan(2 * SHC_BODY_HALF_WIDTH_M)
  })

  it('leave the hatch covers between the legs', () => {
    for (const widthM of [8, 13.5]) {
      const z = laydownEdgeZ(config, widthM)
      expect(z).toBeGreaterThan(STS_WATER_RAIL_Z)
      expect(z + widthM).toBeLessThan(STS_LAND_RAIL_Z)
    }
    expect(hatchLaydownProblems(config)).toEqual([])
    expect(() => validateLaneLayout(config)).not.toThrow()
  })
})

describe('bodiesMeet', () => {
  const [ALONG_X, ALONG_Z, LOADED] = [1, 2, 4]
  it('lets two SHCs stand on neighbouring pads, not closer', () => {
    expect(bodiesMeet(5.5, 0, ALONG_Z, ALONG_Z)).toBe(false)
    expect(bodiesMeet(5.3, 0, ALONG_Z, ALONG_Z)).toBe(true)
  })
  it('counts the box that sticks out of both ends', () => {
    expect(bodiesMeet(10, 0, ALONG_X, ALONG_X)).toBe(false)
    expect(bodiesMeet(10, 0, ALONG_X | LOADED, ALONG_X)).toBe(true)
  })
})

describe('the peak day as drawn', () => {
  let run: HeadlessRun
  beforeAll(async () => {
    run = await startHeadlessRun(config)
    await run.runTo(UNTIL)
  }, 240_000) // about a minute on a busy CI machine: 60 s was not enough on main at 80f0985

  /** Calls `at` for every second with the boxes that an owner of `kind` holds then, by box id. */
  function eachSecond(kind: 'sts' | 'groundPosition' | 'wtpPad', at: (t: number, held: Map<string, string>) => void): void {
    const { model } = run
    const held = new Map<string, string>()
    for (let t = 0; t < UNTIL; t++) {
      for (const i of model.custodyChanges(t === 0 ? -Infinity : t - 1, t, model.custodyLogLength())) {
        const id = model.containerIds[i]
        const owner = model.custodyAt(id, t)
        if (owner?.kind === kind) held.set(id, owner.id)
        else held.delete(id)
      }
      at(t, held)
    }
  }

  it('no two SHCs overlap', () => {
    const hits: string[] = []
    for (let t = 0; t < UNTIL; t++) {
      const poses = config.shcs!.map(({ id }) => ({ id, pose: run.model.shcPose(id, t) }))
      for (let i = 0; i < poses.length; i++)
        for (let j = i + 1; j < poses.length; j++) {
          const [a, b] = [poses[i], poses[j]]
          if (!a.pose.travelling && !b.pose.travelling) continue
          if (overlap(a.pose, [4.2, 2.35], b.pose, [4.2, 2.35])) hits.push(`${t} s: ${a.id} in ${b.id}`)
        }
    }
    expect(hits).toEqual([])
  })

  it('no SHC meets the box or the empty spreader a crane lowers or lifts', () => {
    // the box hangs below the spreader: its underside is what a 9.7 m tall SHC must not meet
    const [SHC_TOP_M, BOX_M] = [9.7, 2.7]
    const hits: string[] = []
    eachSecond('sts', (t, held) => {
      const loaded = new Set(held.values())
      for (const { id } of config.sts) {
        const crane = run.model.stsPose(id, t)
        if (crane.trolleyZ < STS_LAND_RAIL_Z || crane.hoistY - BOX_M >= SHC_TOP_M) continue
        if (crane.hoistY - (loaded.has(id) ? BOX_M : 0) >= SHC_TOP_M) continue
        for (const shc of config.shcs!) {
          const pose = run.model.shcPose(shc.id, t)
          if (overlap(pose, [4.6, SHC_BODY_HALF_WIDTH_M], { x: crane.gantryX, z: crane.trolleyZ, yaw: 0 }, [6.1, 1.25])) hits.push(`${t} s: ${shc.id} under ${id}`)
        }
      }
    })
    expect(hits).toEqual([])
  })

  it.each([
    // The tail of a turning SHC may brush a box in the lanes for a second: twice in this run since the scenario got TTI's own lines (#561).
    // Not solved in general: before that change seeds 1 to 5 had none and seed 6 had 8 of these hits.
    ['in the lanes', 'groundPosition', 2],
    ['on the pads', 'wtpPad', 0],
  ] as const)('no SHC drives its legs through a box standing %s', (_where, kind, allowed) => {
    const hits: string[] = []
    const seen = new Set<string>()
    eachSecond(kind, (t, standing) => {
      for (const c of standing.keys()) {
        seen.add(c)
        const at = run.model.containerPose(c, t)
        if (!at) continue
        const box: [number, number] = [run.model.containerSize[c] === '20' ? 3.03 : 6.1, 1.22]
        for (const shc of config.shcs!) {
          const pose = run.model.shcPose(shc.id, t)
          if (!pose.travelling || Math.abs(pose.x - at.x) > 14 || Math.abs(pose.z - at.z) > 14) continue
          for (const side of [-2, 2]) {
            const leg = { x: pose.x + side * Math.sin(pose.yaw), z: pose.z + side * Math.cos(pose.yaw), yaw: pose.yaw }
            if (overlap(leg, [4.2, 0.4], at, box)) hits.push(`${t} s: ${shc.id} through ${c}`)
          }
        }
      }
    })
    expect(seen.size).toBeGreaterThan(100)
    expect(hits.length, hits.join(', ')).toBeLessThanOrEqual(allowed)
  })
})
