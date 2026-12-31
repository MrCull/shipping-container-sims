/** The trains' models fit the railway the engine lays (#564): sizes, gauge, and pieces that each have their own paint. */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { railLayoutOf, WAGONS } from '../engine'
import { TTI_PRESET_NAME, presets } from '../terminals/presets'
import { railGeometry } from '../modules/railTrack'
import { LOCO, LOCO_LAMPS, TRACK, type TrainSet } from '../modules/trainModels'

const meta = (name: string) => JSON.parse(readFileSync(new URL(`../assets/models/trains/${name}.meta.json`, import.meta.url), 'utf8'))
const LOCO_FILES = [['flat', 'loco-eu'], ['well', 'loco-na']] as const

describe('the models of the trains', () => {
  it('has a flat wagon as long as the engine’s, buffer to buffer, and wells that share their trucks', () => {
    const { overBuffersM, boundsMin, boundsMax } = meta('wagon-flat').dimensions
    expect(overBuffersM).toBe(WAGONS['flat-60'].pitchM)
    expect(boundsMin[0]).toBeCloseTo(-overBuffersM / 2, 1)
    expect(boundsMax[1]).toBeGreaterThan(WAGONS['flat-60'].floorM - 0.02)
    expect(meta('wagon-well').dimensions.truckCentresM).toBeCloseTo(WAGONS['well-40'].pitchM, 6)
  })

  it.each(LOCO_FILES)('has the %s locomotive standing on the rail, its bogies and lamps inside it', (set: TrainSet, file) => {
    const { boundsMin, boundsMax } = meta(file).dimensions
    expect(Math.abs(boundsMin[1])).toBeLessThan(0.12)
    expect(boundsMax[1]).toBeGreaterThan(4)
    for (const x of LOCO[set].bogieX) expect(Math.abs(x)).toBeLessThan(LOCO[set].halfM - 3)
    for (const [x, y, z] of LOCO_LAMPS[set]) {
      expect(x).toBeLessThan(LOCO[set].halfM)
      expect(y).toBeLessThan(boundsMax[1])
      expect(Math.abs(z)).toBeLessThan(boundsMax[2])
    }
  })

  it('lays the rails of every track with their inner faces the gauge apart', () => {
    const tracks = railLayoutOf(presets[TTI_PRESET_NAME]())!.tracksZ
    expect(tracks).toHaveLength(3)
    const { gaugeM } = TRACK.flat
    expect(gaugeM).toBe(1.668)
    const { steel } = railGeometry([[[0, tracks[1]], [10, tracks[1]]]], gaugeM, 0, 0.14)
    const p = steel.getAttribute('position')
    const heads = Array.from({ length: p.count }, (_, i) => [p.getY(i), p.getZ(i) - tracks[1]]).filter(([y, z]) => y > 0.12 && z > 0).map(([, z]) => z)
    expect(2 * Math.min(...heads)).toBeCloseTo(gaugeM, 1)
  })
})
