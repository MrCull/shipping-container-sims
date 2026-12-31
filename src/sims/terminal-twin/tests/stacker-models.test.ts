/** The reach stacker's model (#564) stands on its wheels and has room where the engine lets it turn. */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { railLayoutOf } from '../engine'
import { STACKER_BOX_AHEAD_M } from '../modules/sceneModel'
import { STACKER_PIVOT, STACKER_RAM } from '../modules/stackerModels'
import { TTI_PRESET_NAME, presets } from '../terminals/presets'

const body = JSON.parse(readFileSync(new URL('../assets/models/reach-stacker/stacker-body.meta.json', import.meta.url), 'utf8'))

describe('the model of the reach stacker', () => {
  it('stands on six wheels, double in front, with the wheelbase of the machine it is named after', () => {
    const at = (x: number) => body.wheels.filter((w: { x: number }) => w.x === x)
    expect(body.wheels).toHaveLength(6)
    expect(at(0)).toHaveLength(4)
    expect(at(-6.5)).toHaveLength(2)
    for (const w of body.wheels) expect(w.y).toBeCloseTo(body.dimensions.tyreM / 2, 6)
  })

  it('has its boom turn behind the lift rams, which push it up from in front', () => {
    expect(STACKER_PIVOT.forwardM).toBeLessThan(STACKER_RAM.footForwardM)
    expect(STACKER_PIVOT.upM).toBeGreaterThan(STACKER_RAM.footY)
  })

  it('can turn between the row of boxes and the train without its tail touching either', () => {
    const rail = railLayoutOf(presets[TTI_PRESET_NAME]())!
    const { boundsMin, boundsMax } = body.dimensions
    // the middle of the machine turns on the lane, its front axle 3 m ahead of it
    const tail = Math.hypot(boundsMin[0] + 3, 1.53)
    const halfBoxM = 1.22
    expect(boundsMax[2]).toBeLessThan(STACKER_BOX_AHEAD_M)
    expect(tail).toBeLessThan(Math.min(rail.trackZ - rail.laneZ, rail.laneZ - rail.rowZ) - halfBoxM)
  })
})
