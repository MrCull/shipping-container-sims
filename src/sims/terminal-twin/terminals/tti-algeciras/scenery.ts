/**
 * TTI Algeciras scenery: the Rock of Gibraltar across the bay (true scale and placement), the coast that curves round the
 * bay, Algeciras and its hills behind the terminal, and the 550 m North Quay, non-operational, at the terminal's north end
 * facing a sea channel. Scene axes: quay along +x (south), water towards -z (east).
 *
 * Two sources. The phase 2 GLBs (`modelParts`: Rock, far coast, Gibraltar shore, ships at anchor, tanks, Isla Verde road and
 * rail) are one draw call each; until one loads, a few merged boxes stand in its place. The land (`landscape.ts`), the town,
 * port sheds, truck park, scrub fields and trees (`townscape.ts`) are built in code, so there is nothing to download.
 */
type Box = [x: number, y: number, z: number, w: number, h: number, d: number]

/** Merged flat boxes (centre and size): the stand-in a part shows until its GLB loads. */
function boxes(list: Box[]): THREE.BufferGeometry {
  const parts = list.map(([x, y, z, w, h, d]) => new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z))
  const merged = mergeGeometries(parts)!
  for (const g of parts) g.dispose()
  return merged
}

import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { jaggedRidge, ridge } from '../../modules/backdropGeometry'
import { withGroundDetail } from '../../modules/groundDetail'
import { createFacadeMaterial } from '../../modules/facadeMaterial'
import { buildParkedCars } from '../../modules/parkedCars'
import { buildParkedTrucks } from '../../modules/parkedTrucks'
import { treeMaterials, Trees, type TreeSpot } from '../../modules/trees'
import { QUAY_ABOVE_WATER_M } from '../../scenario/vesselClasses'
import type { SceneryContext, TerminalScenery } from '../sceneryTypes'
import { NORTH_QUAY_LENGTH_M, ROCK, SURROUNDINGS, TTI_GROUND, TTI_ROAD_NORTH_END_X } from './constants'
import { landGeometry } from './landscape'
import { northSideStore } from './northSide'
import { basinGeometry, PLOT_Y, portGeometry, townGeometry } from './townscape'

/** Built once per page: a reset builds a new scene, and `dispose` only frees the GPU's copy of a geometry. */
let built: { land: THREE.BufferGeometry; town: ReturnType<typeof townGeometry>; port: ReturnType<typeof portGeometry> } | null = null
const surroundings = () => (built ??= { land: landGeometry(), town: townGeometry(), port: portGeometry() })

export const TTI_SCENERY: TerminalScenery = {
  kind: 'tti',
  parts: ['coast', 'rock', 'hills', 'northQuay', 'shore', 'anchorage', 'tanks', 'landside', 'port', 'parkedTrucks', 'parkedCars', 'fields', 'town', 'trees', 'tarmacSouth', 'northGround', 'seaChannel', 'basinWalls'],
  modelParts: {
    rock: 'backdrop-rock',
    coast: 'backdrop-coast',
    shore: 'scenery-shore',
    anchorage: 'scenery-anchorage',
    tanks: 'scenery-tanks',
    landside: 'scenery-landside',
  },
  // Ticket #172: the road stops at the north land edge; the GLB's baked road runs further north, so it is cut there on load.
  modelClipX: { landside: TTI_ROAD_NORTH_END_X },
  ownLand: true,
  // the North Quay's water edge: beyond it lies the sea channel
  apronNorthM: TTI_GROUND.northQuayEdgeM,
  // The Rock's far foot is ~9.8 km out; at 24 km the fog is still only ~40% there, so it reads as haze, not a sky-coloured void.
  fogFarM: 24000,
  // From the apron, a low pose facing the water (about 12 degrees down): the Rock sits on the horizon, 33 degrees wide, in the frame.
  defaultCameraOffset: { x: 40, y: 45, z: 210 },
  groundStore: northSideStore,
  build(ctx: SceneryContext): void {
    const track = <T extends { dispose(): void }>(thing: T): T => (ctx.track(thing), thing)
    const midX = ctx.quayLengthM / 2
    // The Rock: procedural fallback is the silhouette extruded across its width; the GLB adds the cross-section.
    ctx.add('rock', ridge(ROCK.profile, ROCK.widthM), ctx.flat('#8f9288'), midX + ROCK.offsetSouthM, 0, -ROCK.distanceM)
    // The low isthmus and Spanish coast running away from the Rock.
    ctx.add('coast', ridge(jaggedRidge(6000, 300, 6, 26, 11), 500), ctx.flat('#8a8f77'), midX + 7200, -0.5, -6200)
    // The surroundings (#123): stand-ins here, the GLBs carry the detail.
    const at = SURROUNDINGS
    ctx.add('shore', boxes([[-1500, 0, 540, 5800, 6, 400], [-4900, 0, 1000, 2900, 6, 1400]]), ctx.flat('#b9ae8a'), midX + at.shore.x, at.shore.y, at.shore.z)
    ctx.add('anchorage', boxes([[-2900, 0, -900, 245, 12, 42], [-300, 0, 1300, 330, 14, 58], [1500, 0, 1500, 260, 14, 40], [3100, 0, 900, 200, 10, 32]]), ctx.flat('#3a3f46'), midX + at.anchorage.x, at.anchorage.y, at.anchorage.z)
    ctx.add('tanks', boxes([[-100, 0, 0, 220, 20, 90], [100, 0, 0, 120, 20, 90]]), ctx.flat('#d8d8d4'), at.tanks.x, at.tanks.y, at.tanks.z)
    // the road and its kerb run from the north land edge (ticket #172) to the south end, 3 000 m past the terminal's middle
    const roadWestX = TTI_ROAD_NORTH_END_X - (midX + at.landside.x)
    const roadEastX = 3000
    const roadMidX = (roadWestX + roadEastX) / 2
    const roadLenM = roadEastX - roadWestX
    ctx.add('landside', boxes([[roadMidX, 0, -10, roadLenM, 0.1, 30], [roadMidX, 0, 12, roadLenM, 0.3, 16]]), ctx.flat('#4a4d52'), midX + at.landside.x, at.landside.y, at.landside.z)
    // The land: coast, hills and mountains in one smooth mesh, then what stands on it.
    const country = withGroundDetail(track(new THREE.MeshLambertMaterial({ vertexColors: true })), 'country')
    const { land, town, port } = surroundings()
    ctx.add('hills', land, country, 0, 0, 0)
    const facade = track(createFacadeMaterial(ctx.daylight))
    const townGroup = new THREE.Group()
    townGroup.name = 'town'
    for (const chunk of town.chunks) townGroup.add(new THREE.Mesh(track(chunk), facade))
    ctx.group.add(townGroup)
    // the lorries cast shadows on the truck park
    ctx.add('port', port.geometry, facade, 0, 0, 0).receiveShadow = true
    ctx.group.add(buildParkedTrucks(port.trucks, PLOT_Y, track), buildParkedCars(port.cars, PLOT_Y, track))
    // over the concrete it lies on, also from kilometres away
    const field = withGroundDetail(track(new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetUnits: -4 })), 'country')
    ctx.add('fields', port.fields, field, 0, 0, 0)
    const trees = new THREE.Group()
    trees.name = 'trees'
    const leaves = treeMaterials(track)
    // the port's, the north shore's and the inland ones apart: a camera facing the sea draws neither of the last two
    const isNorth = (t: TreeSpot) => t.x < -TTI_GROUND.greenStartM
    const way = ctx.wayOut
    const portTrees = way ? port.trees.filter((t) => t.x < way.x0 || t.x > way.x1 || t.z > SURROUNDINGS.landside.z) : port.trees
    for (const spots of [portTrees, town.trees.filter(isNorth), town.trees.filter((t) => !isNorth(t))]) {
      for (const kind of ['pine', 'broadleaf'] as const) {
        const own = spots.filter((t) => t.kind === kind)
        if (own.length > 0) trees.add(new Trees(own, kind, leaves, track))
      }
    }
    ctx.group.add(trees)
    // The built ground (#147), after the aerial photo: tarmac south, a sea channel at the sea's level, then grey ground north of it.
    const g = TTI_GROUND
    const L = ctx.quayLengthM
    const concrete = withGroundDetail(ctx.flat(g.tarmacColour), 'concrete')
    // slabs 3 m thick like the terminal's apron, so their edges reach the water
    const ground = (name: string, x0: number, x1: number) => ctx.add(name, new THREE.BoxGeometry(x1 - x0, 3, 900), concrete, (x0 + x1) / 2, -1.5, 450)
    ground('tarmacSouth', L + 600, L + 600 + g.southTarmacM)
    const channelNorth = -(g.northQuayEdgeM + g.seaChannelM)
    ground('northGround', -g.greenStartM, channelNorth)
    // The channel's water runs on west behind the beach, where the coast bends inland; the land hides the rest of it.
    const water = new THREE.PlaneGeometry(6000, 900).rotateX(-Math.PI / 2)
    ctx.add('seaChannel', water, ctx.water, -g.northQuayEdgeM - 3000, -QUAY_ABOVE_WATER_M, 450).receiveShadow = true
    ctx.add('basinWalls', basinGeometry(), facade, 0, 0, 0)
    // North Quay: 550 m of bare quay on the terminal's north apron, facing the sea channel, no cranes, no lights. Built along local x, turned to run along z
    // (local +z, the landward side of the slab, points south, into the terminal).
    const north = new THREE.Group()
    north.name = 'northQuay'
    north.rotation.y = Math.PI / 2
    north.position.set(-g.northQuayEdgeM - 2, 0, g.northQuayStartZ + NORTH_QUAY_LENGTH_M / 2)
    const slabGeo = new THREE.BoxGeometry(NORTH_QUAY_LENGTH_M, 0.3, g.northQuayDepthM)
    const slab = new THREE.Mesh(slabGeo, withGroundDetail(ctx.flat('#8b8d8c'), 'concrete'))
    slab.position.set(0, 0.06, 2 + g.northQuayDepthM / 2)
    slab.receiveShadow = true
    const edgeGeo = new THREE.BoxGeometry(NORTH_QUAY_LENGTH_M, 0.32, 1)
    const edge = new THREE.Mesh(edgeGeo, ctx.flat('#6f6a55'))
    edge.position.set(0, 0.08, 2)
    const posts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.4, 0.5, 1.1, 6), ctx.flat('#4a4d52'), 12)
    const m = new THREE.Matrix4()
    for (let i = 0; i < 12; i++) {
      m.makeTranslation(-NORTH_QUAY_LENGTH_M / 2 + 25 + i * 45, 0.7, 4)
      posts.setMatrixAt(i, m)
    }
    ctx.track(slabGeo)
    ctx.track(edgeGeo)
    ctx.track(posts.geometry)
    north.add(slab, edge, posts)
    ctx.group.add(north)
  },
}
