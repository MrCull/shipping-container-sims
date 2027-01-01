/** London Gateway (#602): ten rows, six truck places, the gate at the high-X end, a truck road that steps, and nothing of TTI's. */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { ascSpanM, blockSpecs, createSimulation, landsideGraphOf, landsideRoute, maxTransferStalls, roadLine, ROAD_HALF_WIDTH_M, STALL_PITCH_M, validateScenario } from '../engine'
import { widenedX } from '../modules/ascRig'
import { buildBackdrop } from '../modules/backdrop'
import { gatePlacements, landsideMastSpots } from '../modules/infrastructureLayout'
import { lotLayout } from '../modules/landsideLot'
import { machineLiveryOf, orangeSillGeometry, SHC_SILL_TOP_M } from '../modules/machineLivery'
import { footprintPoint, type Footprint } from '../modules/meshPainter'
import { planOf } from '../modules/planModel'
import { applyOverrides } from '../scenario/overrides'
import { placeOf, TERMINAL_CATALOGUE } from '../terminals/catalogue'
import { coastGeometry } from '../terminals/london-gateway/coast'
import { CANVEY, CORYTON_POINT } from '../terminals/london-gateway/coastData'
import { drawnLandHeight, landHeight } from '../terminals/london-gateway/landscape'
import { BARE_PLOTS, BYPASS, DHL, OCEAN_BOULEVARD, PARK_HEADING, ROADS, SHEDS, TANKS, THAMES_HAVEN, UPS, WOOD, type Line, type Spot } from '../terminals/london-gateway/mapData'
import { distanceTo, inside, smooth } from '../terminals/london-gateway/paint'
import { estateGeometry } from '../terminals/london-gateway/estate'
import { xOf } from '../terminals/london-gateway/layout.today'
import { loadScenery } from '../terminals/looks'
import { presets } from '../terminals/presets'

const NORMAL = 'London Gateway, normal day'
const config = presets[NORMAL]!()
const g = landsideGraphOf(config)
const blocks = blockSpecs(config)
const [west, east] = g.stretches

describe('London Gateway', () => {
  it('has the published quay, cranes, blocks and carriers', () => {
    expect([config.quay.lengthM, config.sts.length, config.yard!.blocks.length, config.shcs!.length]).toEqual([1690, 16, 39, 60])
    expect(config.yard!.ascsPerBlock).toBe(2)
    expect(blocks.reduce((n, b) => n + b.bays, 0)).toBe(1521)
    expect(blocks.every((b) => b.rows === 10 && b.tiers === 5)).toBe(true)
  })

  it('stands its blocks in two groups with the measured gap, berth 4 at the high-X end', () => {
    const xs = blocks.map((b) => b.x)
    const gaps = xs.slice(1).map((x, i) => x - xs[i]!)
    expect(Math.min(...gaps)).toBeGreaterThan(ascSpanM(10))
    expect(gaps.filter((gap) => gap > 100)).toEqual([215])
    expect(xs[xs.length - 1]).toBe(xOf(45))
    expect(blocks[blocks.length - 1]!.bays).toBeGreaterThan(blocks[0]!.bays)
  })

  it('gives every block the place and the bays measured from the satellite picture', () => {
    const table = readFileSync(new URL('../../../../docs/reference/london-gateway/MEASUREMENTS.md', import.meta.url), 'utf8')
    const measured = [...table.matchAll(/^\| [WE]\d+ \| (\d+) \|[^|]*\|[^|]*\|[^|]*\| (\d+) \|/gm)].map((m) => ({ x: xOf(Number(m[1])), bays: Number(m[2]) }))
    expect(measured).toHaveLength(39)
    expect(blocks.map((b) => ({ x: b.x, bays: b.bays }))).toEqual(measured.sort((a, b) => a.x - b.x))
  })

  it('says what is assumed and simplified, and has its trains', () => {
    const version = TERMINAL_CATALOGUE.find((x) => x.id === 'london-gateway')!.versions[0]!
    expect(version).toMatchObject({ assumed: expect.anything(), simplified: expect.anything() })
    expect(config.rail).toMatchObject({ stackers: 5, carriers: { kind: 'cassettes' } })
    expect(config.rail!.timetable).toHaveLength(11)
    expect(config.rail!.gantries!.tracksAtM).toHaveLength(6)
  })
})

describe('ten rows', () => {
  it('widen the yard crane and make room for six truck places, and leave eight rows as they were', () => {
    expect(ascSpanM(8)).toBeCloseTo(25.4)
    expect(ascSpanM(10)).toBeCloseTo(30.6)
    expect([maxTransferStalls(8), maxTransferStalls(10)]).toEqual([5, 6])
    for (const b of blocks) {
      const own = g.stalls.filter((s) => s.blockId === b.id).map((s) => s.x)
      expect(own).toHaveLength(6)
      expect(Math.max(...own) - Math.min(...own) + STALL_PITCH_M).toBeLessThan(ascSpanM(10))
    }
  })

  it('refuse a sixth place under an eight-row crane', () => {
    const narrow = structuredClone(config)
    narrow.yard!.rows = 8
    expect(validateScenario(narrow).errors.length).toBeGreaterThan(0)
  })

  it('move the legs of the crane model apart and keep its middle', () => {
    expect(widenedX(0, 5.2)).toBe(0)
    expect(widenedX(12.7, 5.2)).toBeCloseTo(15.3)
    expect(widenedX(-12.7, 5.2)).toBeCloseTo(-15.3)
  })

  it('stay when the scenario is changed in the dialog', () => {
    const changed = applyOverrides(config, { yard: { blocks: config.yard!.blocks.map((b) => ({ bays: b.bays!, tiers: 4, wtpPads: b.wtpPads, transferStalls: 6 })), asc: config.kinematics.asc, ascsPerBlock: 2, start: { mode: 'empty' } } } as never)
    expect(changed.yard!.rows).toBe(10)
    expect(validateScenario(changed).errors).toEqual([])
  })
})

describe('the gate at the high-X end', () => {
  it('lies past the west end of the quay, its office on the outside', () => {
    expect(g.dir).toBe(-1)
    const pastQuay = [...g.inLanes, ...g.outLanes].map((l) => l.x - config.quay.lengthM)
    expect(Math.min(...pastQuay)).toBeGreaterThan(740) // measured: about 840 m
    expect(Math.max(...pastQuay)).toBeLessThan(940)
    expect(g.gate.westX).toBeGreaterThan(g.gate.eastX)
    const office = gatePlacements(g).find((p) => p.key === 'gate-office')!
    expect(office.x).toBeGreaterThan(g.gate.westX)
  })

  it('reaches every truck place and gets every truck out again', () => {
    for (const stall of g.stalls) {
      const inward = landsideRoute(g, g.gate.queueHeadNode, g.stallNode[stall.id]!)
      expect(inward.at(-1), stall.id).toBe(g.stallNode[stall.id])
      for (const lane of g.outLanes) expect(landsideRoute(g, g.stallNode[stall.id]!, lane.endNode).at(-1), `${stall.id} to ${lane.id}`).toBe(lane.endNode)
    }
  })

  it('keeps the masts and the trailer park off the roads', () => {
    const roads = (['in', 'out'] as const).flatMap((road) => {
      const line = roadLine(g, road, g.gate.westX)
      return line.slice(1).map((b, i) => ({ x0: Math.min(b.x, line[i]!.x), x1: Math.max(b.x, line[i]!.x), z0: Math.min(b.z, line[i]!.z), z1: Math.max(b.z, line[i]!.z) }))
    })
    const onRoad = (x: number, z: number) => roads.some((r) => x > r.x0 - ROAD_HALF_WIDTH_M && x < r.x1 + ROAD_HALF_WIDTH_M && z > r.z0 - ROAD_HALF_WIDTH_M && z < r.z1 + ROAD_HALF_WIDTH_M)
    expect(landsideMastSpots(g).filter(([x, z]) => onRoad(x, z))).toEqual([])
    const lot = lotLayout(g)!.trailerPark
    expect(lot.x1).toBeLessThan(Math.min(...g.inLanes.map((l) => l.x)))
    expect(lot.z0).toBeGreaterThan(west!.roadOutZ + ROAD_HALF_WIDTH_M)
  })
})

describe('the stepped truck road', () => {
  it('has a stretch behind each group of blocks, the longer blocks farther inland', () => {
    expect(g.stretches).toHaveLength(2)
    expect(west!.roadInZ - east!.roadInZ).toBeGreaterThan(40)
    const lanesOf = (z: number) => g.lanes.filter((l) => l.z === z).length
    expect([lanesOf(west!.laneZ), lanesOf(east!.laneZ)]).toEqual([9, 30])
  })

  it('steps in the gap between the groups', () => {
    const line = roadLine(g, 'in', g.gate.westX)
    expect(line.map((p) => p.z)).toEqual([west!.roadInZ, west!.roadInZ, east!.roadInZ, east!.roadInZ])
    expect(line[1]!.x).toBeGreaterThan(blocks[29]!.x)
    expect(line[1]!.x).toBeLessThan(blocks[30]!.x)
  })

  it('is two strips on the plan of the start screen, inside its bounds', () => {
    const plan = planOf(config)
    expect(plan.gate!.roads).toHaveLength(2)
    for (const r of plan.gate!.roads) expect(r.x0).toBeLessThan(r.x1)
    expect(plan.bounds.x1).toBeGreaterThanOrEqual(g.gate.westX)
  })
})

describe('nothing of TTI', () => {
  it('names its machines after itself, and TTI keeps its own', () => {
    const signs = (name: string) => JSON.stringify(machineLiveryOf(presets[name]!())?.machines ?? null)
    expect(signs(NORMAL)).toContain('LONDON GATEWAY')
    for (const name of Object.keys(presets)) {
      if (placeOf(name)!.terminal.id === 'tti-algeciras') expect(signs(name), name).toBe('null')
      else expect(signs(name), name).not.toMatch(/TTI|ALGECIRAS|^null$/)
    }
  })

  it('paints only the low faces of a shuttle carrier orange', () => {
    const boxAt = (y: number) => new THREE.BoxGeometry(1, 1, 1).translate(0, y, 0)
    const red = (geometry: THREE.BufferGeometry) => {
      const uv = geometry.getAttribute('uv')
      for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.06, 0.06)
      return geometry
    }
    const low = orangeSillGeometry(red(boxAt(SHC_SILL_TOP_M - 0.6)), new THREE.Matrix4())
    const high = orangeSillGeometry(red(boxAt(SHC_SILL_TOP_M)), new THREE.Matrix4())
    expect(low.getAttribute('uv').getY(0)).toBeCloseTo(0.06 + 0.125)
    expect(high.getAttribute('uv').getY(0)).toBeCloseTo(0.06)
  })

  it('stands on a low estuary: jetty and tanks to the east, the Kent bank opposite, the terminal on its own concrete', async () => {
    const scenery = await loadScenery(config)
    expect(scenery.kind).toBe('london-gateway')
    const backdrop = buildBackdrop(scenery, config.quay.lengthM)
    for (const part of scenery.parts) expect(backdrop.group.getObjectByName(part), part).toBeDefined()
    // looking inland from the river +x is on the left, so the jetty stands on the right, some 240 m past the quay
    const atTheQuayLine: number[] = []
    backdrop.group.getObjectByName('estate')!.traverse((o) => {
      const at = (o as THREE.Mesh).geometry?.getAttribute('position')
      for (let i = 0; i < (at?.count ?? 0); i++) if (Math.abs(at!.getZ(i)) < 20) atTheQuayLine.push(at!.getX(i))
    })
    expect(atTheQuayLine.length).toBeGreaterThan(100)
    expect(atTheQuayLine.reduce((a, b) => Math.max(a, b))).toBeLessThan(-100)
    expect(atTheQuayLine.reduce((a, b) => Math.min(a, b))).toBeGreaterThan(-420)
    backdrop.dispose()
    expect(landHeight(-90, 20)).toBeLessThan(-2.5) // open water between the quay and the jetty
    expect(landHeight(800, -1000)).toBeLessThan(-2.5) // the river
    expect(landHeight(800, -2300)).toBeGreaterThan(-2.5) // Kent
    expect(landHeight(800, -2300)).toBeLessThan(5)
    expect(landHeight(-250, 20)).toBeLessThan(-2.5) // under the jetty
    for (const [x, z] of [[800, 400], [2500, 600]]) expect(landHeight(x!, z!)).toBeLessThanOrEqual(-1)
  })
})

describe('the land round London Gateway', () => {
  const outline = (f: Footprint, grow = 0): Line => ([[-1, 1], [1, 1], [1, -1], [-1, -1]] as const)
    .map(([a, c]) => footprintPoint(f, a * (f.length / 2 + grow), c * (f.width / 2 + grow)))
  /** Points every 5 m or less round an outline, or along a road. */
  const walk = (line: Line, closed = false): Spot[] => (closed ? [...line, line[0]!] : line).flatMap((to, i, all) => {
    const from = all[i - 1] ?? to
    const steps = Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / 5) || 1
    return Array.from({ length: steps }, (_, k): Spot => [from[0] + ((to[0] - from[0]) * (k + 1)) / steps, from[1] + ((to[1] - from[1]) * (k + 1)) / steps])
  })
  const square = (name: string, eavesM: number, at: Omit<Footprint, 'heading'>) => ({ name, eavesM, at: { ...at, heading: PARK_HEADING } })
  const dhl = square('DHL', DHL.lowM, { x: DHL.x, z: DHL.z, length: DHL.length, width: DHL.lowWidth + DHL.tallWidth })
  const ups = Object.entries(UPS.wings).map(([wing, { along: [a0, a1], across: [b0, b1] }]) => {
    const [x, z] = footprintPoint({ x: UPS.x, z: UPS.z, length: 0, width: 0, heading: PARK_HEADING }, (a0 + a1) / 2, (b0 + b1) / 2)
    return square(`UPS ${wing}`, UPS.eavesM, { x, z, length: a1 - a0, width: b1 - b0 })
  })
  const buildings = [...SHEDS.map((s) => square(s.name, s.eavesM, s)), dhl, ...ups]
  const { north, south, single } = OCEAN_BOULEVARD
  const roads = [...ROADS, ...BYPASS, { width: 8.4, line: north }, { width: 8.4, line: south }, { width: 13, line: single }].map(({ width, line }) => ({ width, line: smooth(line) }))
  const estate = estateGeometry()
  const at = estate.buildings.getAttribute('position')
  const corners = Array.from({ length: at.count }, (_, i) => [at.getX(i), at.getY(i), at.getZ(i)] as const)

  it('stands every real building clear of the others, the roads and the bare plots', () => {
    const clashes: string[] = []
    for (const { name, at: f } of buildings) {
      // half a metre in: the wings of UPS touch
      const edge = walk(outline(f, -0.5), true)
      for (const other of buildings) if (other.name !== name && edge.some(([x, z]) => inside(outline(other.at), x, z))) clashes.push(`${name} / ${other.name}`)
      BARE_PLOTS.forEach((plot, i) => {
        if (edge.some(([x, z]) => inside(plot, x, z)) || inside(outline(f), ...plot[0]!)) clashes.push(`${name} / bare plot ${i}`)
      })
      roads.forEach(({ width, line }, i) => {
        if (walk(line).some(([x, z]) => inside(outline(f, width / 2), x, z))) clashes.push(`${name} / road ${i}`)
      })
    }
    expect(clashes).toEqual([])
  })

  it('draws all 18 of them, DHL 42 m high', () => {
    expect(SHEDS.length + 2).toBe(18) // DHL and UPS
    const top = (f: Footprint) => corners.reduce((y, [x, cy, z]) => (inside(outline(f, 0.3), x, z) ? Math.max(y, cy) : y), 0)
    for (const { name, eavesM, at: f } of buildings) expect(top(f), name).toBeGreaterThanOrEqual(eavesM)
    expect(top(dhl.at)).toBeGreaterThanOrEqual(DHL.tallM)
    expect(top(dhl.at)).toBeLessThan(DHL.tallM + 6) // plant on the roof
  })

  it('leaves the bare plots, Thames Haven and the wood without buildings or tanks', () => {
    const plots = [...BARE_PLOTS, THAMES_HAVEN, WOOD]
    expect(corners.filter(([x, y, z]) => y > 1.5 && plots.some((plot) => inside(plot, x, z)))).toEqual([])
    for (const [x, z] of TANKS) expect(plots.some((plot) => inside(plot, x, z)), `tank at ${x}, ${z}`).toBe(false)
    for (const { x, z } of [...estate.trucks, ...estate.cars]) expect(plots.some((plot) => inside(plot, x, z)), `parked at ${x}, ${z}`).toBe(false)
  })

  it('keeps trees and parked cars off the roads and out of the buildings', () => {
    const inTheWay = [...estate.trees, ...estate.cars].filter(({ x, z }) => roads.some(({ width, line }) => distanceTo(line, x, z) < width / 2) || buildings.some((b) => inside(outline(b.at), x, z)))
    expect(inTheWay).toEqual([])
    expect(estate.trees.length).toBeGreaterThan(500)
  })

  it('costs no more to draw than a tenth over the invented estate it replaced', () => {
    expect(estate.buildings.index!.count / 3).toBeLessThan(33_800) // was 30,666
  })
})

describe('the coast downstream of London Gateway', () => {
  const coast = coastGeometry()
  const cornersOf = (geometry: THREE.BufferGeometry) => {
    const at = geometry.getAttribute('position')
    return Array.from({ length: at.count }, (_, i) => [at.getX(i), at.getY(i), at.getZ(i)] as const)
  }

  it('keeps Canvey an island: water all round it, and the river open past its south shore', () => {
    for (const [x, z] of CANVEY) expect(landHeight(x, z), `mainland at ${x}, ${z}`).toBeLessThan(-1)
    for (const [x, z] of [[-3200, 500], [-1450, 1900], [-7500, 1700], [-4700, -800]]) {
      expect(landHeight(x!, z!)).toBeLessThan(-2.5)
      expect(inside(CANVEY, x!, z!) || inside(CORYTON_POINT, x!, z!)).toBe(false)
    }
  })

  it('stands every house and tank on land', () => {
    const wet = cornersOf(coast.canvey).filter(([x, y, z]) => y > 3 && ![CANVEY, CORYTON_POINT].some((land) => inside(land, x, z)))
    expect(wet).toEqual([])
    // eaves 3.2 or 5.6 m and a roof of up to 4 m: none buried, none in the air, none in a creek
    const downs = cornersOf(coast.downs)
    const above = downs.map(([x, y, z]) => y - drawnLandHeight(x, z))
    expect(Math.max(...above)).toBeLessThan(13)
    expect(downs.filter(([x, , z]) => drawnLandHeight(x, z) < -2.5)).toEqual([])
    // the first four corners of a house are a wall: two at its foot, two at its eaves
    const house = 16 + 14
    expect(downs.length % house).toBe(0)
    for (let i = 0; i < downs.length; i += house) {
      const walls = above.slice(i, i + 16)
      expect(Math.max(...walls), `buried at ${downs[i]}`).toBeGreaterThan(1)
      for (const j of [0, 1, 4, 5, 8, 9, 12, 13]) expect(walls[j], `in the air at ${downs[i + j]}`).toBeLessThan(0.3)
    }
  })

  it('keeps the houses of Canvey off the sea wall', () => {
    const wall = [...CANVEY, CANVEY[0]!]
    const houses = cornersOf(coast.canvey).filter(([x, y, z]) => y > 3 && x < -4600 && z > -150 && distanceTo(wall, x, z) < 20)
    expect(houses).toEqual([])
  })

  it('stays cheap: a backdrop, drawn whole whenever a corner of it is in view', () => {
    expect(coast.canvey.index!.count / 3).toBeLessThan(24_000)
    expect(coast.downs.index!.count / 3).toBeLessThan(15_000)
  })
})

describe('a run', () => {
  it('serves trucks with the yard cranes and breaks no rule', { timeout: 120000 }, () => {
    const sim = createSimulation(presets[NORMAL]!({ movesScale: 0.1 }), {}, { invariants: { sweepEvery: 500 } })
    sim.runUntil({ time: 3600 })
    expect(sim.invariantReport().violations).toEqual([])
    const log = sim.eventLog()
    expect(log.filter((e) => e.type === 'TruckGateOut').length).toBeGreaterThan(5)
    expect(log.some((e) => e.type.startsWith('LandCarrier'))).toBe(false)
    expect(config.landside!.handover).toBeUndefined()
  })
})
