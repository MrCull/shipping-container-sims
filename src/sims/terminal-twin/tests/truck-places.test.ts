/**
 * Trucks served beside the gate (#577) as the screens and the 3D ground show them: the gatehouse's truck places and shuttles,
 * a truck's block, the yard page's truck figures, the setup override and the painted ground agree with the engine.
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { createSimulation, landCarrierGraphOf, landsideGraphOf, railLayoutOf, type Simulation } from '../engine'
import { buildGateBook, createGateBookReader, type GateBookData } from '../modules/gateBookings'
import { handoverGround } from '../modules/handoverGround'
import { collectYard, startAges } from '../modules/yardBlocks'
import { fixtures } from '../scenario/fixtures'
import { applyOverrides } from '../scenario/overrides'
import { presets, TTI_PRESET_NAME } from '../terminals/presets'
import { createCraneWorkReader } from '../worker/craneWork'
import { createYardCraneReader } from '../worker/yardCraneWork'

const config = fixtures['trucks-beside-the-gate']

const readerFor = (sim: Simulation) => createGateBookReader({ places: sim.query.transferStalls().map((s) => s.id), carriers: sim.query.landCarriers().map((c) => c.id) })

describe('the truck places at the gatehouse', () => {
  let sim: Simulation
  let data: GateBookData
  beforeAll(() => {
    sim = createSimulation(config)
    sim.runUntil()
    data = readerFor(sim).read(sim.eventLog(), sim.query.appointmentBook())
  })

  it('shows what the engine has at the same time: who stands where, and which shuttle carries what', () => {
    const live = createSimulation(config)
    let carrying = 0
    let standing = 0
    const waits = new Set<string>()
    for (let t = 60; t <= sim.now; t += 60) {
      live.runUntil({ time: t })
      const now = buildGateBook(data, t).handover!
      for (const s of live.query.transferStalls()) {
        const truck = s.truckId === null ? null : live.query.truck(s.truckId)
        const shown = now.places.find((p) => p.id === s.id)!.truck
        // the place is shown free once the last box is done; the truck may still be pulling out
        if (shown === null) expect(truck === null || truck.legs.every((l) => l.done)).toBe(true)
        else {
          expect(shown).toMatchObject({ id: truck!.id, atS: truck!.atStallAt })
          const { wait } = shown.step!
          waits.add(wait)
          // its own box first, then the one it collects, wherever that is
          const next = truck!.legs.find((l) => l.kind === 'drop' && !l.done) ?? truck!.legs.find((l) => !l.done)
          if (!next) continue // its last box is done, it drives off in a moment
          expect(wait.startsWith(next.kind)).toBe(true)
          const at = live.query.container(next.containerId).custody.kind
          if (next.kind === 'pick') expect(at).toBe({ 'pick.turn': 'yardSlot', 'pick.dig': 'yardSlot', 'pick.crane': at === 'asc' ? 'asc' : 'yardSlot', 'pick.shuttle': 'wtpPad', 'pick.coming': at === 'shc' ? 'shc' : 'wtpPad' }[wait as string])
        }
        if (shown?.atS != null) standing++
      }
      for (const c of live.query.landCarriers()) {
        const shown = now.carriers.find((x) => x.id === c.id)!
        expect(shown.state === 'carry' ? shown.boxId : null).toBe(c.carrying)
        expect(shown.state === 'free').toBe(c.jobId === null)
        if (c.carrying) carrying++
      }
    }
    expect(carrying).toBeGreaterThan(0)
    expect(standing).toBeGreaterThan(0)
    expect(waits.size).toBeGreaterThan(3)
  })

  it("names the block of a truck's boxes, never the group of places", () => {
    const rows = buildGateBook(data, sim.now).rows.filter((r) => r.stage === 'gone')
    expect(rows.length).toBeGreaterThan(0)
    for (const r of rows) expect(['B01', 'B02']).toContain(r.blockId)
  })

  it('has no truck places where trucks drive to the blocks', () => {
    const plain = createSimulation(fixtures['dual-truck-transaction'])
    plain.runUntil({ time: 600 })
    expect(buildGateBook(createGateBookReader().read(plain.eventLog(), plain.query.appointmentBook()), 600).handover).toBeNull()
  })

  it("counts the cranes' work on truck boxes as truck work, not as ship work", () => {
    const spans = [...createYardCraneReader()(sim.eventLog()).cranes.values()].flatMap((c) => c.spans)
    const legs = sim.eventLog().flatMap((e) => (e.type === 'TruckArrived' ? e.payload.legs.map((l) => ({ ...l, truckId: e.payload.truckId })) : []))
    for (const kind of ['drop', 'pick'] as const) {
      const theirs = legs.filter((l) => l.kind === kind)
      expect(theirs.length).toBeGreaterThan(0)
      for (const l of theirs) expect(spans.find((s) => s.boxId === l.containerId && s.task === (kind === 'drop' ? 'unload' : 'load'))?.truckId, `${kind} ${l.containerId}`).toBe(l.truckId)
    }
  })

  it('counts the boxes brought out for trucks on the yard page, from the gate to the ground place', () => {
    const ages = startAges(createSimulation(config).query)
    const yard = collectYard(sim.query, sim.config, createYardCraneReader()(sim.eventLog()), createCraneWorkReader().cranes(sim.eventLog()), ages, sim.now)
    const landside = new Set(landCarrierGraphOf(sim.config)!.pads.map((p) => p.id))
    const out = sim.eventLog().filter((e) => e.type === 'AscDroppedAtWtp' && landside.has(e.payload.wtpPadId))
    expect(out.length).toBeGreaterThan(0)
    expect(yard.blocks.reduce((n, b) => n + b.trucks, 0)).toBe(out.length)
    for (const b of yard.blocks) {
      expect(b.landPads).toHaveLength(5)
      expect(b.truckS).toBeGreaterThanOrEqual(0)
    }
  })
})

describe('the setup choice', () => {
  const tti = presets[TTI_PRESET_NAME]()

  it('sets the places and shuttles, or sends the trucks to the blocks', () => {
    expect(applyOverrides(tti, { handover: { places: 6, carriers: 4 } }).landside!.handover).toEqual({ kind: 'gate-area', places: 6, carriers: 4, fetchAhead: true })
    expect(applyOverrides(tti, { handover: null }).landside!.handover).toBeUndefined()
    expect(applyOverrides(tti, {}).landside!.handover).toEqual(tti.landside!.handover)
  })
})

describe('the painted ground', () => {
  it.each([TTI_PRESET_NAME])('%s: covers every place, parking bay and lane and the train’s row, and keeps off the trucks’ roads', (name) => {
    const config = presets[name]()
    const graph = landCarrierGraphOf(config)!
    const paving = handoverGround(graph, railLayoutOf(config)).filter((p) => p.kind === 'paving' || p.kind === 'apron')
    const covered = (x: number, z: number) => paving.some((p) => Math.abs(x - p.x) <= p.w / 2 && Math.abs(z - p.z) <= p.d / 2)
    for (const n of Object.values(graph.nodes)) if (n.kind !== 'pad') expect(covered(n.x, n.z), n.id).toBe(true)
    const roads = landsideGraphOf(config)
    const places = new Set(graph.places.map((p) => p.id))
    for (const e of roads.edges) {
      const [a, b] = [roads.nodes[e.from], roads.nodes[e.to]]
      // the ways onto the truck places are shared on purpose
      if (b.kind !== 'lane' || a.kind !== 'lane' || places.has(b.id)) continue
      for (let k = 0; k <= 20; k++) {
        const [x, z] = [a.x + ((b.x - a.x) * k) / 20, a.z + ((b.z - a.z) * k) / 20]
        expect(covered(x, z), `${e.from} to ${e.to}`).toBe(false)
      }
    }
  })
})
