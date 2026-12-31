/** Ground wear and the landside lot: where the pieces lie (their look is checked by eye with `pnpm run tt:looks`). */
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { blockSpecs, landCarrierGraphOf, landsideGraphOf, laneGraphOf } from '../engine'
import { buildGroundWear, createWearMaterial, laneRuns, wearPieces, type WearPiece } from '../modules/groundWear'
import { buildLandsideLot, lotLayout } from '../modules/landsideLot'
import { presets, TTI_PRESET_NAME } from '../terminals/presets'
import { PORT_PLOTS } from '../terminals/tti-algeciras/townscape'
import { atBlockEnds } from './blockEnds'

// with the trucks at the block ends: the turnaround and every kind of curve
const config = atBlockEnds(presets[TTI_PRESET_NAME]())
const graph = laneGraphOf(config)
const landside = landsideGraphOf(config)
const input = { graph, landside, blocks: blockSpecs(config), quayLengthM: config.quay.lengthM }
const pieces = wearPieces(input)
const spans = (p: WearPiece, x: number, z: number) =>
  !p.curve && Math.abs(x - p.x) <= (p.alongX ? p.length : p.width) / 2 + 0.01 && Math.abs(z - p.z) <= (p.alongX ? p.width : p.length) / 2 + 0.01

describe('ground wear', () => {
  it('joins touching and two-way edges of one line into one run, and keeps a gap', () => {
    const nodes = { a: { x: 0, z: 5 }, b: { x: 10, z: 5 }, c: { x: 25, z: 5 }, d: { x: 40, z: 5 }, e: { x: 60, z: 5 } }
    const edge = (from: string, to: string) => ({ from, to, axis: 'x' as const })
    expect(laneRuns({ nodes, edges: [edge('b', 'c'), edge('a', 'b'), edge('b', 'a'), edge('d', 'e')] })).toEqual([
      { axis: 'x', at: 5, from: 0, to: 25 },
      { axis: 'x', at: 5, from: 40, to: 60 },
    ])
  })

  it('puts tyre tracks under every lane the machines drive, and none on the access road outside the terminal', () => {
    const covered = (kind: WearPiece['kind'], a: { x: number; z: number }, b: { x: number; z: number }) =>
      pieces.some((p) => p.kind === kind && spans(p, a.x, a.z) && spans(p, b.x, b.z))
    for (const e of graph.edges) expect(covered('shcTrack', graph.nodes[e.from], graph.nodes[e.to]), `${e.from} ${e.to}`).toBe(true)
    for (const e of landside.edges) {
      // round the turnaround and on and off the manoeuvring lanes trucks drive curves, not the edges
      const curved = /^ls:(loop|LI@|LO@)/.test(e.zone ?? '') || e.from === landside.out['ls:LP4'][0].to
      expect(covered('truckTrack', landside.nodes[e.from], landside.nodes[e.to]), `${e.from} ${e.to}`).toBe(e.from !== landside.access!.startNode && !curved)
    }
    const curves = pieces.filter((p) => p.curve)
    expect(curves).toHaveLength(landside.stalls.length + 2 * landside.lanes.length + 1)
    const { roadInZ, roadOutZ, eastX } = landside.gate
    const turnaround = curves[curves.length - 1].curve!
    expect(turnaround[0]).toMatchObject({ x: eastX, z: roadInZ })
    expect(turnaround[turnaround.length - 1].z).toBeCloseTo(roadOutZ, 6)
  })

  it('is the same on every load and one mesh', () => {
    expect(wearPieces(input)).toEqual(pieces)
    const mesh = buildGroundWear(input)
    expect(mesh.geometry.index!.count / 3).toBeLessThan(6000)
    mesh.geometry.computeBoundingBox()
    expect(mesh.geometry.boundingBox!.min.y).toBe(mesh.geometry.boundingBox!.max.y)
    mesh.geometry.dispose()
    mesh.material.dispose()
  })

  it('hooks into the basic material of this three.js version', () => {
    const shader = { uniforms: {} as Record<string, unknown>, vertexShader: THREE.ShaderLib.basic.vertexShader, fragmentShader: THREE.ShaderLib.basic.fragmentShader }
    createWearMaterial().onBeforeCompile(shader as never, null as never)
    expect(shader.vertexShader).toContain('vWearOf = wearOf;')
    expect(shader.fragmentShader).toContain('float wearAlpha()')
    expect(shader.fragmentShader).toContain('vWearOf.y * wearAlpha()')
  })
})

describe('ground wear beside the gate (#577)', () => {
  const config = presets[TTI_PRESET_NAME]()
  const landCarriers = landCarrierGraphOf(config)!
  const roads = landsideGraphOf(config)
  const pieces = wearPieces({ graph: laneGraphOf(config), landside: roads, landCarriers, blocks: blockSpecs(config), quayLengthM: config.quay.lengthM })

  it('has tracks on the carriers road, a curve per truck place and none for a turnaround', () => {
    const at = (z: number) => pieces.some((p) => p.kind === 'shcTrack' && p.alongX && Math.abs(p.z - z) < 0.01)
    expect([landCarriers.road.westboundZ, landCarriers.road.eastboundZ].map(at)).toEqual([true, true])
    expect(pieces.filter((p) => p.curve)).toHaveLength(roads.stalls.length + 2 * roads.lanes.length)
  })

  it('keeps the parked trailers clear of the shorter roads too', () => {
    const area = lotLayout(roads)!.trailerPark
    expect(Math.max(roads.gate.roadOutZ, ...roads.stalls.map((s) => s.z)) + 3.5).toBeLessThan(area.z0)
  })
})

describe('landside lot', () => {
  const lot = lotLayout(landside)!

  it('lies clear of every road and gate lane a truck drives', () => {
    const area = lot.trailerPark
    for (const e of landside.edges) {
      const a = landside.nodes[e.from]
      const b = landside.nodes[e.to]
      const apart = Math.max(a.x, b.x) + 3.5 < area.x0 || Math.min(a.x, b.x) - 3.5 > area.x1 || Math.max(a.z, b.z) + 3.5 < area.z0 || Math.min(a.z, b.z) - 3.5 > area.z1
      expect(apart, `${e.from} ${e.to}`).toBe(true)
    }
  })

  it('leaves the ground beyond its strip to the scenery', () => {
    // the TTI scenery's truck park starts at z = 525
    expect(lot.trailerPark.z1).toBeLessThan(PORT_PLOTS.truckPark.z - PORT_PLOTS.truckPark.width / 2)
  })

  it('parks every trailer on its asphalt, apart from the next', () => {
    const p = lot.trailerPark
    expect(lot.trailers.length).toBeGreaterThan(60)
    for (const v of lot.trailers) expect(v.x - 1.3 > p.x0 && v.x + 1.3 < p.x1 && v.z - 6.5 > p.z0 && v.z + 6.5 < p.z1).toBe(true)
    for (const [i, a] of lot.trailers.entries()) for (const b of lot.trailers.slice(i + 1)) expect(Math.abs(a.x - b.x) > 2.6 || Math.abs(a.z - b.z) > 13).toBe(true)
  })

  it('costs at most four draw calls and frees all it makes', () => {
    const made: { dispose(): void }[] = []
    const group = buildLandsideLot(lot, (thing) => (made.push(thing), thing))
    expect(group.children).toHaveLength(3)
    expect(group.getObjectByName('parkedTrailers')!.children).toHaveLength(2)
    group.traverse((o) => {
      const m = o as THREE.Mesh
      if (m.isMesh) for (const part of [m.geometry, m.material as THREE.Material]) expect(made.includes(part)).toBe(true)
    })
    for (const m of made) m.dispose()
  })

  it('is left out where there is no room', () => {
    expect(lotLayout({ ...landside, access: { ...landside.access!, z: landside.gate.roadOutZ + 50 } })).toBeNull()
  })
})
