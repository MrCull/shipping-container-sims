/**
 * Lanes behind the crane and shuttles that keep apart (`apron.keepClear`, the presets): as drawn, second by second, no SHC runs into
 * another one or through a box standing on the ground (`engine/shcClearance.ts`).
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { startHeadlessRun, type HeadlessRun } from '../cli/headlessPose'
import { laneGraphOf, STS_LAND_RAIL_Z, STS_WATER_RAIL_Z } from '../engine'
import { hatchLaydownProblems, laydownEdgeZ } from '../engine/hatch'
import { validateLaneLayout } from '../engine/laneGraph'
import { bodiesMeet, SHC_BODY_HALF_WIDTH_M } from '../engine/shcClearance'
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
  }, 60_000)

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
})
