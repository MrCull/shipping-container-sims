/** Two rows of WTP pads in front of each block (`apron.padRows`, the presets): an SHC drives over the front pads to the rear ones. */
import { describe, expect, it } from 'vitest'
import { blockSpecs, createSimulation, laneGraphOf, shortestPath, STRADDLE_CARRY_M, validateLaneLayout, type EventOf } from '../engine'
import { presets, SMALL_PRESET_NAME } from '../terminals/presets'
import { CARRY_HEIGHT_M } from '../terminals/shuttleYard'
import type { ApronLayout, ScenarioConfig } from '../scenario/types'

const small = (): ScenarioConfig => presets[SMALL_PRESET_NAME]()
const withApron = (apron: Partial<ApronLayout>): ScenarioConfig => {
  const config = small()
  return { ...config, apron: { ...config.apron, ...apron } }
}

describe('layout', () => {
  const config = small()
  const graph = laneGraphOf(config)
  const block = blockSpecs(config)[0]
  const pads = graph.pads.filter((p) => p.blockId === block.id)
  const perRow = config.yard!.blocks[0].wtpPads

  it('puts the second row behind the first, in the same columns, numbered on from it', () => {
    expect(pads.map((p) => p.id)).toEqual(Array.from({ length: 2 * perRow }, (_, i) => `${block.id}-WTP${i + 1}`))
    expect(pads.map((p) => p.row)).toEqual(pads.map((_, i) => (i < perRow ? 0 : 1)))
    for (let k = 0; k < perRow; k++) {
      expect(pads[k + perRow].x).toBe(pads[k].x)
      expect(pads[k + perRow].z - pads[k].z).toBe(18)
    }
  })

  it('moves the stacks back behind the last row', () => {
    const one = blockSpecs(withApron({ padRows: 1 }))[0]
    expect(block.wtpZ).toBe(one.wtpZ)
    expect(block.lastPadZ).toBe(pads[perRow].z)
    expect(block.firstBayZ - one.firstBayZ).toBeCloseTo(18)
  })

  it('reaches a rear pad straight over the front one and holds both on the way', () => {
    const [front, rear] = [pads[1], pads[perRow + 1]]
    const clear = graph.padClearNode[rear.id]
    expect(clear).toBe(graph.padClearNode[front.id])
    expect(shortestPath(graph, clear, graph.padNode[rear.id])).toEqual([clear, graph.padNode[front.id], graph.padNode[rear.id]])
    for (const e of graph.edges.filter((o) => o.from === graph.padNode[rear.id] || o.to === graph.padNode[rear.id])) {
      expect(e.zone).toBe(rear.id)
      expect(e.overZone).toBe(front.id)
    }
  })

  it('refuses a second row where SHCs cannot drive over a standing box, or where the rows overlap', () => {
    expect(CARRY_HEIGHT_M).toBeGreaterThan(STRADDLE_CARRY_M)
    expect(() => validateLaneLayout(config)).not.toThrow()
    expect(() => validateLaneLayout(withApron({ keepClear: false }))).toThrow(/keepClear/)
    expect(() => validateLaneLayout(withApron({ padRowPitchM: 10 }))).toThrow(/padRowPitchM/)
    expect(() => validateLaneLayout(withApron({ padRows: 1.5 }))).toThrow(/padRows/)
    const low = small()
    low.kinematics.shc!.liftHeightM = 1
    expect(() => validateLaneLayout(low)).toThrow(/liftHeightM/)
  })
})

describe('a busy small terminal', () => {
  it('uses both rows both ways, and a trip to a rear pad holds the front pad until the SHC is off it again', () => {
    const config = presets[SMALL_PRESET_NAME]({ movesScale: 0.5 })
    for (const b of config.yard!.blocks) b.wtpPads = 2 // scarce, so the rear row is needed
    const sim = createSimulation(config)
    const row = new Map(laneGraphOf(config).pads.map((p) => [p.id, p]))
    const used = { discharge: [0, 0], load: [0, 0] }
    let checked = 0
    sim.runUntil({ time: 4 * 3600 })
    for (const e of sim.eventLog()) {
      if (e.type === 'ShcPickedAtWtp') used.load[row.get(e.payload.wtpPadId)!.row]++
      if (e.type !== 'ShcJobAssigned') continue
      const pad = row.get(e.payload.wtpPadId)
      if (!pad || pad.row === 0) continue
      const front = `${pad.blockId}-WTP${pad.index - 1}`
      const windows = (zone: string): EventOf<'ShcJobAssigned'>['payload']['reservations'] => e.payload.reservations.filter((r) => r.zone === zone)
      expect(windows(pad.id)).toHaveLength(1)
      expect(windows(front)).toHaveLength(1)
      expect(windows(front)[0].from).toBeLessThan(windows(pad.id)[0].from)
      expect(windows(front)[0].to).toBeGreaterThanOrEqual(windows(pad.id)[0].to)
      checked++
    }
    for (const e of sim.eventLog()) if (e.type === 'ShcDroppedAtWtp') used.discharge[row.get(e.payload.wtpPadId.replace(/[af]$/, ''))!.row]++
    expect(checked).toBeGreaterThan(10)
    for (const n of [...used.discharge, ...used.load]) expect(n).toBeGreaterThan(3) // discharge needs the rear row least often: 5 times
    expect(sim.invariantReport().violations).toEqual([])
  }, 30_000)
})
