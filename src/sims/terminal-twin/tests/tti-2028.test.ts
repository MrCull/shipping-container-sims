/** TTI Algeciras 2028 (#601): six more blocks, trucks at the block ends, in at the north and out at the south. */
import { describe, expect, it } from 'vitest'
import { blockSpecs, buildLandsideGraph, createSimulation, landsideRoute, OUT_ROAD_SECTION_M, ROAD_HALF_WIDTH_M, TRUCK_FRONT_M, validateScenario, type EngineEvent } from '../engine'
import { buildBackdrop } from '../modules/backdrop'
import { gateClusters, gatePlacements, wayOutOf } from '../modules/infrastructureLayout'
import { planOf } from '../modules/planModel'
import { composeScenario } from '../scenario/compose'
import { applyOverrides } from '../scenario/overrides'
import { startDateOf } from '../modules/startDate'
import { defaultStartDate } from '../modules/time'
import { loadScenery } from '../terminals/looks'
import { presets } from '../terminals/presets'
import { PEAK_DAY_PRESET_NAME, TTI_2028_PEAK_DAY_PRESET_NAME, TTI_2028_PRESET_NAME, TTI_PRESET_NAME, SURROUNDINGS } from '../terminals/tti-algeciras/constants'
import { PORT_PLOTS, PORT_SHEDS } from '../terminals/tti-algeciras/townscape'

const config = presets[TTI_2028_PRESET_NAME]!()
const g = buildLandsideGraph(config)
const lastBlockX = Math.max(...config.yard!.blocks.map((b) => b.x))
const places = (c: typeof config) => c.yard!.blocks.reduce((n, b) => n + (b.reeferRacks ?? 0) * 64, 0)

describe('TTI Algeciras 2028', () => {
  it('has the published blocks and cranes, and about 900 more reefer places', () => {
    const today = presets[TTI_PRESET_NAME]!()
    expect([config.yard!.blocks.length, config.sts.length, config.shcs!.length]).toEqual([22, 10, 29])
    expect(config.yard!.blocks.every((b) => b.bays! >= 43)).toBe(true)
    expect(config.yard!.ascsPerBlock).toBe(2)
    expect(places(config) - places(today)).toBe(896)
    // today's blocks stay where they are
    expect(config.yard!.blocks.slice(0, 16).map((b) => b.x)).toEqual(today.yard!.blocks.map((b) => b.x))
    expect(Math.max(...blockSpecs(config).map((b) => b.x)) + 15).toBeLessThan(config.quay.lengthM)
  })

  it.each([[TTI_2028_PRESET_NAME, TTI_PRESET_NAME], [TTI_2028_PEAK_DAY_PRESET_NAME, PEAK_DAY_PRESET_NAME]])('%s has the ships and trucks of %s', (planned, today) => {
    const [a, b] = [presets[planned]!(), presets[today]!()]
    expect(a.vessels).toEqual(b.vessels)
    expect(a.landside!.hourlyProfile).toEqual(b.landside!.hourlyProfile)
    // the same trains, with tractors instead of shuttle carriers (#600)
    expect(a.rail).toEqual({ ...b.rail, rowPlaces: undefined, carriers: { kind: 'tractors', count: 10 } })
    expect(a.landside!.handover).toBeUndefined()
  })

  it('starts on its own date, not this week', () => {
    expect(startDateOf(TTI_2028_PRESET_NAME).getFullYear()).toBe(2028)
    expect(startDateOf(TTI_2028_PRESET_NAME).getHours()).toBe(8)
    expect(startDateOf(TTI_PRESET_NAME)).toEqual(defaultStartDate())
  })
})

describe('a way out at the far end of the road', () => {
  it('is past the last block, with one road and no loop back', () => {
    expect(g.farExit).toBe(true)
    expect(g.loop).toEqual([])
    expect(Object.keys(g.nodes).filter((id) => id.startsWith('ls:RO@'))).toEqual([])
    for (const l of g.inLanes) expect(l.x).toBeLessThan(Math.min(...config.yard!.blocks.map((b) => b.x)))
    for (const l of g.outLanes) expect(l.x).toBeGreaterThan(lastBlockX + 15)
    for (const e of g.edges.filter((e) => e.zone?.startsWith('ls:SI@'))) expect(e.lengthM).toBeLessThanOrEqual(OUT_ROAD_SECTION_M + 1e-6)
  })

  it('is reached from every truck place without turning back north', () => {
    for (const s of g.stalls)
      for (const l of g.outLanes) {
        const xs = landsideRoute(g, g.stallNode[s.id]!, l.endNode).map((id) => g.nodes[id]!.x)
        for (let i = 1; i < xs.length; i++) expect(xs[i]!, `${s.id} to ${l.id}`).toBeGreaterThanOrEqual(xs[i - 1]!)
      }
  })

  it('ends at the public road, clear of the trucks that come in on it', () => {
    for (const l of g.outLanes) expect(g.nodes[l.endNode]!.z + TRUCK_FRONT_M).toBeLessThan(g.access!.z - 2 * ROAD_HALF_WIDTH_M)
    const exits = g.edges.filter((e) => e.zone?.startsWith('ls:SE@'))
    expect(exits.length).toBeGreaterThan(10)
    for (const e of exits) expect(e.lengthM).toBeLessThanOrEqual(OUT_ROAD_SECTION_M + 1e-6)
  })

  it('keeps clear of the plots, the sheds and the tank farm beside it', () => {
    const { x, z } = SURROUNDINGS.tanks
    // the farm's concrete is 420 by 240 m (`build_scenery_tanks`)
    const farm = { x, z, length: 420, width: 240, heading: 0 }
    const road = g.edges.filter((e) => e.zone?.startsWith('ls:SE@')).map((e) => [g.nodes[e.from]!, g.nodes[e.to]!] as const)
    for (const p of [...Object.values(PORT_PLOTS), ...PORT_SHEDS, farm])
      for (const [a, b] of road) {
        const apartX = Math.max(Math.min(a.x, b.x) - (p.x + p.length / 2), p.x - p.length / 2 - Math.max(a.x, b.x))
        const apartZ = Math.max(Math.min(a.z, b.z) - (p.z + p.width / 2), p.z - p.width / 2 - Math.max(a.z, b.z))
        expect(Math.max(apartX, apartZ), `${a.id} beside x ${p.x}, z ${p.z}`).toBeGreaterThan(ROAD_HALF_WIDTH_M)
      }
  })

  /** The terminal as the settings make it: `blocks` of today's size but `bays` long. */
  const resized = (quayLengthM: number, blocks: number, bays: number) => {
    const block = { bays, tiers: 5, wtpPads: 5, transferStalls: 5 }
    return buildLandsideGraph(composeScenario(config, { overrides: { quayLengthM, derive: true }, yard: { blocks: Array.from({ length: blocks }, () => block), asc: config.kinematics.asc! } }))
  }

  it('never leads back past its own out lanes, however wide the yard is made in the settings', () => {
    const wide = resized(1400, 38, 45)
    const lastOut = Math.max(...wide.outLanes.map((l) => l.x))
    expect(lastOut).toBeGreaterThan(config.landside!.exitRoad!.toX)
    expect(wide.exitRoad!.toX).toBeGreaterThan(lastOut)
  })

  it('stops behind the gate when the blocks are made so long that the gate stands on the exit road', () => {
    const long = resized(850, 22, 71)
    expect(long.gate.entryZ).toBeGreaterThan(config.landside!.exitRoad!.z)
    expect(long.exitRoad).toBeNull()
    for (const l of long.outLanes) {
      expect(long.nodes[l.endNode]!.z).toBeGreaterThan(long.gate.entryZ)
      expect(long.nodes[l.endNode]!.z + TRUCK_FRONT_M).toBeLessThan(long.access!.z - 2 * ROAD_HALF_WIDTH_M)
    }
  })

  it('is refused where the blocks are so long that the gate stands on the public road', () => {
    const errors = (bays: number) => {
      const c = structuredClone(config)
      delete c.rail // trains need more room behind the blocks still (rail-tractors.test.ts)
      for (const b of c.yard!.blocks) b.bays = bays
      return validateScenario(c).errors.map((e) => e.key)
    }
    expect(errors(71)).toEqual([])
    expect(errors(72)).toEqual(['setup.check.wayOut'])
  })

  it('is a gate of its own in the drawing, the plan and the scenery', async () => {
    const [wayIn, wayOut] = gateClusters(g)
    expect(wayIn!.map((s) => s.kind)).toEqual(['in', 'in', 'in', 'oog'])
    expect(wayOut!.map((s) => s.kind)).toEqual(['out', 'out', 'out'])
    // a lane module each, islands between and at both ends of each gate, one office
    expect(gatePlacements(g).map((p) => p.key).filter((k) => k === 'gate-island')).toHaveLength(5 + 4)
    expect(gatePlacements(g).filter((p) => p.key === 'gate-office')).toHaveLength(1)
    expect(planOf(config).gate!.wayOut!.x0).toBeGreaterThan(lastBlockX)
    const strip = wayOutOf(g)!
    const trees = (wayOutStrip: typeof strip | null) => {
      const b = buildBackdrop(scenery, 850, undefined, undefined, wayOutStrip)
      let n = 0
      b.group.getObjectByName('trees')!.traverse((o) => (n += (o as { count?: number }).count ?? 0))
      b.dispose()
      return n
    }
    const scenery = await loadScenery(config)
    expect(trees(strip)).toBeLessThan(trees(null))
  })

  it('goes back beside the way in when trucks are served beside the gate', () => {
    const beside = buildLandsideGraph(applyOverrides(config, { handover: { places: 8, carriers: 5 } }))
    expect(beside.farExit).toBe(false)
    expect(Math.max(...beside.outLanes.map((l) => l.x))).toBeLessThan(beside.stalls[0]!.x)
  })
})

describe('a run', () => {
  const sim = createSimulation(presets[TTI_2028_PEAK_DAY_PRESET_NAME]!({ movesScale: 0.1 }), {}, { invariants: { sweepEvery: 500 } })
  sim.runUntil({ time: 3600 })
  const log = sim.eventLog()

  it('lets trucks out at the south and breaks no rule', { timeout: 120000 }, () => {
    const outs = log.filter((e): e is Extract<EngineEvent, { type: 'TruckGateOut' }> => e.type === 'TruckGateOut')
    expect(outs.length).toBeGreaterThan(5)
    for (const e of outs) {
      const along = e.payload.segments.filter((s) => s.axis === 'x')
      expect(along.at(-1)!.to).toBeGreaterThan(lastBlockX)
      for (const s of along) expect(s.to).toBeGreaterThanOrEqual(s.from)
    }
    expect(sim.invariantReport().violations).toEqual([])
  })

  it('uses no shuttle carrier for a truck', () => {
    expect(log.some((e) => e.type.startsWith('LandCarrier'))).toBe(false)
  })
})
