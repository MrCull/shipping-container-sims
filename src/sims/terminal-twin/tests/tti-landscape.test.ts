/** The land round TTI Algeciras: what is water, what is land, and that nothing stands on the wrong one. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { buildLandsideGraph } from '../engine'
import { FACADE, MeshPainter } from '../modules/meshPainter'
import { presets } from '../terminals/presets'
import { QUAY_ABOVE_WATER_M } from '../scenario/vesselClasses'
import { SURROUNDINGS, TTI_PRESET_NAME } from '../terminals/tti-algeciras/constants'
import { BUILT_GROUND, landGeometry, landHeight } from '../terminals/tti-algeciras/landscape'
import { PORT_PLOTS, PORT_SHEDS, portGeometry, townGeometry } from '../terminals/tti-algeciras/townscape'

const SEA_Y = -QUAY_ABOVE_WATER_M
const config = presets[TTI_PRESET_NAME]()

/** The ships at anchor, read from the generator: name, kind, x, z, length. */
function anchoredShips(): { name: string; x: number; z: number; length: number }[] {
  const source = readFileSync(join(__dirname, '../assets/generators/tt_assets/infrastructure.py'), 'utf8')
  const list = source.slice(source.indexOf('ANCHORAGE = ['), source.indexOf('def build_scenery_anchorage'))
  return [...list.matchAll(/\('(a\d)', '\w+', (-?\d+), (-?\d+), (\d+)/g)].map(([, name, x, z, length]) => ({ name, x: Number(x), z: Number(z), length: Number(length) }))
}

const verticesOf = (g: THREE.BufferGeometry) => {
  const p = g.getAttribute('position')
  return Array.from({ length: p.count }, (_, i) => ({ x: p.getX(i), y: p.getY(i), z: p.getZ(i) }))
}

describe('the bay', () => {
  it('has water under and around every ship at anchor', () => {
    const ships = anchoredShips()
    expect(ships).toHaveLength(9)
    for (const s of ships) {
      const x = config.quay.lengthM / 2 + SURROUNDINGS.anchorage.x + s.x
      const z = SURROUNDINGS.anchorage.z + s.z
      for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) expect(landHeight(x + dx * s.length, z + dz * s.length), s.name).toBeLessThan(SEA_Y - 1)
    }
  })

  it('leaves the berths and their approach clear of land', () => {
    for (let x = 0; x <= config.quay.lengthM; x += 50) for (let z = -5000; z < 0; z += 250) expect(landHeight(x, z)).toBeLessThan(SEA_Y - 1)
  })
})

describe('the land', () => {
  it('stays below the built ground it runs under, and rises to hills inland', () => {
    for (let x = BUILT_GROUND.minX + 1; x < BUILT_GROUND.maxX; x += 90) for (let z = 0; z < BUILT_GROUND.maxZ; z += 60) expect(landHeight(x, z)).toBeLessThan(0)
    expect(landHeight(400, 950)).toBeLessThan(3)
    expect(Math.max(...Array.from({ length: 60 }, (_, i) => landHeight(-3000 + i * 120, 5500)))).toBeGreaterThan(150)
  })

  it('joins La Linea to the coast at the head of the bay, below its streets', () => {
    for (let x = -6300; x <= -2700; x += 100) expect(landHeight(x, -8000), `x ${x}`).toBeGreaterThan(SEA_Y)
    for (let x = -5300; x <= -2700; x += 100) for (let z = -8850; z <= -7450; z += 100) {
      expect(landHeight(x, z)).toBeLessThan(SEA_Y + 2 + 6 * Math.min(1, (z + 8900) / 900))
    }
  })

  it('is one mesh facing up, the same every time', () => {
    const g = landGeometry()
    const normal = g.getAttribute('normal')
    const used = new Set(g.index!.array)
    for (const i of used) expect(normal.getY(i)).toBeGreaterThan(0)
    expect(g.index!.count / 3).toBeLessThan(20_000)
    expect(landGeometry().getAttribute('position').array).toEqual(g.getAttribute('position').array)
  })
})

describe('the town and the port', () => {
  const town = townGeometry()
  const port = portGeometry()

  it('stands on dry land, off the built ground, within its triangle budget', () => {
    const chunks = town.chunks.map(verticesOf)
    for (const v of chunks.flat()) {
      if (landHeight(v.x, v.z) < SEA_Y) throw new Error(`a building stands in the water at ${v.x}, ${v.z}`)
      if (v.x > BUILT_GROUND.minX && v.x < BUILT_GROUND.maxX && v.z < BUILT_GROUND.maxZ) throw new Error(`a town building stands in the port at ${v.x}, ${v.z}`)
    }
    expect(town.chunks.reduce((sum, c) => sum + c.index!.count / 3, 0)).toBeLessThan(110_000)
    expect(port.geometry.index!.count / 3).toBeLessThan(15_000)
    expect(town.trees.length + port.trees.length).toBeLessThan(1_600)
  })

  it('keeps plots and sheds off every road and queue of the landside graph', () => {
    const graph = buildLandsideGraph(config)
    const nodes = Object.values(graph.nodes)
    for (const f of [...Object.values(PORT_PLOTS), ...PORT_SHEDS]) {
      const turned = Math.abs(Math.sin(f.heading)) > 0.5
      const halfX = (turned ? f.width : f.length) / 2 + 6
      const halfZ = (turned ? f.length : f.width) / 2 + 6
      for (const n of nodes) expect(Math.abs(n.x - f.x) < halfX && Math.abs(n.z - f.z) < halfZ, `(${n.x}, ${n.z})`).toBe(false)
      // the gate queue's road and the access road run straight between their nodes
      expect(Math.abs(graph.gate.queueX - f.x) < halfX && f.z - halfZ < graph.access!.z && f.z + halfZ > graph.gate.queueHeadZ).toBe(false)
      expect(f.x + halfX > graph.gate.queueX && Math.abs(graph.access!.z - f.z) < halfZ).toBe(false)
    }
  })
})

describe('MeshPainter', () => {
  it('paints a closed box whose faces look outwards, with metres along and up each wall', () => {
    const p = new MeshPainter()
    p.box({ x: 10, z: 20, length: 8, width: 4, heading: 0.7 }, 1, 7, '#ffffff', '#ffffff', FACADE.windows)
    p.roof({ x: 10, z: 20, length: 8, width: 4, heading: 0.7 }, 7, 2, '#ffffff', 1)
    const g = p.build()
    const at = verticesOf(g)
    const normal = g.getAttribute('normal')
    at.forEach((v, i) => expect((v.x - 10) * normal.getX(i) + (v.y - 4) * normal.getY(i) + (v.z - 20) * normal.getZ(i)).toBeGreaterThan(0))
    const facade = g.getAttribute('facade')
    expect([facade.getX(2), facade.getY(2), facade.getZ(2)].map((v) => Math.round(v * 1000) / 1000)).toEqual([8, 6, FACADE.windows])
  })
})
