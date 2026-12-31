/** #562: boxes and trailers on the ground north of TTI's yard, as scenery (their look is checked by eye with `pnpm run tt:looks`). */
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { makeHeadlessRenderer } from '../cli/headlessPose'
import { groundSiteOf, type GroundSite } from '../modules/groundStore'
import { infrastructurePlacements } from '../modules/infrastructureLayout'
import { ParkedVehicles } from '../modules/parkedVehicles'
import { CONTAINER_DIMS, SceneModel } from '../modules/sceneModel'
import { presets, SMALL_PRESET_NAME } from '../terminals/presets'
import { PEAK_DAY_PRESET_NAME, TTI_GROUND, TTI_PRESET_NAME } from '../terminals/tti-algeciras/constants'
import { northSideStore, northStrips } from '../terminals/tti-algeciras/northSide'
import { loadScenery } from '../terminals/looks'

const model = new SceneModel(presets[TTI_PRESET_NAME]())
const site = groundSiteOf(model)!
const store = northSideStore(site)!
await loadScenery(model.config)

interface Rect {
  x0: number
  x1: number
  z0: number
  z1: number
}
const around = (x: number, z: number, halfX: number, halfZ: number): Rect => ({ x0: x - halfX, x1: x + halfX, z0: z - halfZ, z1: z + halfZ })
const overlap = (a: Rect, b: Rect) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0.01 && Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > 0.01

/** Ground the store's boxes and trailers cover. */
function footprints(of = store): Rect[] {
  return [
    ...of.boxes.map((b) => {
      const { length, width } = CONTAINER_DIMS[b.size]
      return Math.abs(Math.cos(b.yaw)) > 0.7 ? around(b.x, b.z, length / 2, width / 2) : around(b.x, b.z, width / 2, length / 2)
    }),
    ...of.trailers.map((t) => around(t.x, t.z, 6.4, 1.25)),
  ]
}

describe("the ground north of TTI's yard", () => {
  it('holds stacks, loose boxes and trailers, the same on every load', () => {
    expect(store.boxes.length).toBeGreaterThan(400)
    expect(store.boxes.length).toBeLessThan(700)
    expect(store.trailers.length).toBeGreaterThan(50)
    expect(northSideStore(site)).toEqual(store)
    expect(new Set(store.boxes.map((b) => b.id)).size).toBe(store.boxes.length)
    const simulated = new Set(model.containerIds.map((id) => id.slice(0, 10)))
    expect(store.boxes.filter((b) => simulated.has(b.id))).toEqual([])
  })

  it('stands clear of shuttle lanes and parking, truck roads, the yard, the masts, the buildings and the water', () => {
    const covered = footprints()
    const { graph, landside, blockList, config } = model
    const machines: Rect[] = []
    for (const g of [graph, landside!]) {
      for (const e of g.edges) {
        const [a, b] = [g.nodes[e.from], g.nodes[e.to]]
        machines.push(around((a.x + b.x) / 2, (a.z + b.z) / 2, Math.abs(a.x - b.x) / 2 + 8, Math.abs(a.z - b.z) / 2 + 8))
      }
    }
    for (const r of machines) expect(covered.filter((c) => overlap(c, r)), JSON.stringify(r)).toEqual([])
    for (const p of infrastructurePlacements({ config, landside, pads: graph.pads, blocks: blockList })) {
      const half = p.key.startsWith('building') ? 13 : 1
      expect(covered.filter((c) => overlap(c, around(p.x, p.z, half, half))), JSON.stringify(p)).toEqual([])
    }
    for (const c of covered) {
      expect(c.x0).toBeGreaterThan(-TTI_GROUND.northQuayEdgeM + 4)
      expect(c.x1).toBeLessThan(site.yardX)
    }
  })

  it('has no two boxes in one place and none in the air', () => {
    const boxes = store.boxes.map((b, i) => ({ ground: footprints()[i], bottom: b.y - CONTAINER_DIMS[b.size].height / 2, top: b.y + CONTAINER_DIMS[b.size].height / 2 }))
    for (const [i, a] of boxes.entries()) {
      const under = boxes.filter((b, j) => j !== i && overlap(a.ground, b.ground))
      for (const b of under) expect(a.bottom >= b.top - 0.001 || b.bottom >= a.top - 0.001).toBe(true)
      const rests = a.bottom < 0.3 || under.some((b) => Math.abs(b.top - a.bottom) < 0.001) || store.trailers.some((t) => Math.abs(t.x - store.boxes[i].x) < 0.01 && Math.abs(t.z - store.boxes[i].z) < 0.01)
      expect(rests, store.boxes[i].id).toBe(true)
    }
  })

  it('follows the yard and the shuttle lanes, and stays away where there is no room', () => {
    // a yard 40 m nearer the North Quay (as at TTI) and starting 22 m farther from the water, with shuttles parked farther inland
    const moved: GroundSite = { ...site, yardX: site.yardX - 40, yardZ0: site.yardZ0 + 22, roadZ: site.roadZ + 22, shuttlesTo: (a, b) => site.shuttlesTo(a, b) + 34 }
    const before = northStrips(site)!
    const after = northStrips(moved)!
    expect(after.quay.x0).toBe(before.quay.x0)
    expect(after.quay.z0).toBe(before.quay.z0 + 34)
    expect(after.yard.x0).toBe(before.yard.x0 - 40)
    expect(after.middle.x0 - after.quay.x1).toBeCloseTo(after.yard.x0 - after.middle.x1, 6)
    expect(after.middle.x0 - after.quay.x1).toBeGreaterThanOrEqual(11)
    for (const c of footprints(northSideStore(moved)!)) expect(c.x1).toBeLessThan(moved.yardX)
    // #563 moves the first block 25 m the other way
    for (const c of footprints(northSideStore({ ...site, yardX: site.yardX + 25 })!)) expect(c.x1).toBeLessThan(site.yardX + 25)
    expect(northSideStore({ ...site, yardX: 40 })).toBeNull()
    expect(northSideStore({ ...site, lines: [] })).toBeNull()
  })

  it('shows on both TTI presets and nowhere else', () => {
    const stored = (name: string) => {
      const view = makeHeadlessRenderer(new SceneModel(presets[name]()))
      const { groundStore } = view.stats()
      view.dispose()
      return groundStore
    }
    expect(stored(TTI_PRESET_NAME)).toEqual({ boxes: store.boxes.length, trailers: store.trailers.length })
    expect(stored(PEAK_DAY_PRESET_NAME).boxes).toBeGreaterThan(400)
    expect(stored(SMALL_PRESET_NAME)).toEqual({ boxes: 0, trailers: 0 })
  })

  it('is drawn with the boxes and trailers already there, but never counted, listed or coloured as the simulation\'s', () => {
    const view = makeHeadlessRenderer(model)
    const camera = new THREE.Vector3(20, 200, 250)
    view.update(0, null, camera)
    const boxLayers = () => (view.scene.getObjectByName('containers') as THREE.Group).children.filter((c): c is THREE.InstancedMesh => (c as THREE.InstancedMesh).isInstancedMesh)
    const drawn = () => boxLayers().reduce((n, m) => n + m.count, 0)
    const simulated = view.stats().containers
    expect(drawn()).toBe(simulated + store.boxes.length)
    expect(Object.keys(view.renderedLiveries()).some((id) => store.boxes.some((b) => b.id === id))).toBe(false)

    let parks = 0
    view.scene.traverse((o) => void (o instanceof ParkedVehicles && o.name === 'parkedTrailers' && parks++))
    expect(parks).toBe(1)

    // in a colour-by mode every stored box is the one flat grey
    view.setColourBy('flow', 'grey')
    view.update(0, null, camera)
    const colours: string[] = []
    const m = new THREE.Matrix4()
    const c = new THREE.Color()
    for (const layer of boxLayers()) {
      for (let i = 0; i < layer.count; i++) {
        layer.getMatrixAt(i, m)
        layer.getColorAt(i, c)
        // west of the yard and inland of the quay only the store's boxes stand
        if (m.elements[12] < site.yardX && m.elements[14] > site.yardZ0) colours.push(c.getHexString())
      }
    }
    expect(colours).toHaveLength(store.boxes.length)
    expect(new Set(colours).size).toBe(1)
    view.dispose()
  })
})
