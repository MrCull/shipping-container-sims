/** Ground wear and the landside lot: where the pieces lie (their look is checked by eye with `pnpm run tt:looks`). */
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { blockSpecs, landsideGraphOf, laneGraphOf } from '../engine'
import { buildGroundWear, createWearMaterial, laneRuns, wearPieces, type WearPiece } from '../modules/groundWear'
import { buildLandsideLot, lotLayout, MAX_CARS, MAX_TRAILERS, type Rect } from '../modules/landsideLot'
import { presets, TTI_PRESET_NAME } from '../scenario/presets'

const config = presets[TTI_PRESET_NAME]()
const graph = laneGraphOf(config)
const landside = landsideGraphOf(config)
const input = { graph, landside, blocks: blockSpecs(config), quayLengthM: config.quay.lengthM }
const pieces = wearPieces(input)
const spans = (p: WearPiece, x: number, z: number) =>
  !p.arc && Math.abs(x - p.x) <= (p.alongX ? p.length : p.width) / 2 + 0.01 && Math.abs(z - p.z) <= (p.alongX ? p.width : p.length) / 2 + 0.01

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
      expect(covered('truckTrack', landside.nodes[e.from], landside.nodes[e.to]), `${e.from} ${e.to}`).toBe(e.from !== landside.access!.startNode)
    }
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

describe('landside lot', () => {
  const lot = lotLayout(landside)!
  const inside = (r: Rect, x: number, z: number, margin: number) => x >= r.x0 + margin && x <= r.x1 - margin && z >= r.z0 + margin && z <= r.z1 - margin

  it('lies clear of every road and gate lane a truck drives', () => {
    for (const area of [lot.trailerPark, lot.carPark!, ...lot.verges]) {
      for (const e of landside.edges) {
        const a = landside.nodes[e.from]
        const b = landside.nodes[e.to]
        const apart = Math.max(a.x, b.x) + 3.5 < area.x0 || Math.min(a.x, b.x) - 3.5 > area.x1 || Math.max(a.z, b.z) + 3.5 < area.z0 || Math.min(a.z, b.z) - 3.5 > area.z1
        expect(apart, `${e.from} ${e.to}`).toBe(true)
      }
    }
  })

  it('parks every vehicle on its own asphalt, apart from the next, within the caps', () => {
    for (const [list, area, cap, gap] of [[lot.trailers, lot.trailerPark, MAX_TRAILERS, 2.6], [lot.cars, lot.carPark!, MAX_CARS, 1.9]] as const) {
      expect(list.length).toBeGreaterThan(cap / 4)
      expect(list.length).toBeLessThanOrEqual(cap)
      for (const v of list) expect(inside(area, v.x, v.z, 1)).toBe(true)
      for (const [i, a] of list.entries()) for (const b of list.slice(i + 1)) expect(Math.abs(a.x - b.x) > gap || Math.abs(a.z - b.z) > 4.5).toBe(true)
    }
  })

  it('costs five draw calls and frees all it makes', () => {
    const made: { dispose(): void }[] = []
    const group = buildLandsideLot(lot, (thing) => (made.push(thing), thing))
    expect(group.children).toHaveLength(5)
    group.traverse((o) => {
      const m = o as THREE.Mesh
      if (m.isMesh) for (const part of [m.geometry, m.material as THREE.Material]) expect(made.includes(part)).toBe(true)
    })
    for (const m of made) m.dispose()
  })

  it('is left out where there is no room', () => {
    expect(lotLayout({ ...landside, access: { ...landside.access!, z: landside.gate.roadOutZ + 60 } })).toBeNull()
  })
})
