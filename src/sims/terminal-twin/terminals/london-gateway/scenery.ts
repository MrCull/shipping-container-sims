/**
 * London Gateway scenery (#602): a wide, brown, low estuary. Seen from the river the oil jetty lies past the right (east) end
 * of the quay with a wood and tanks behind it, the marsh to the left, the logistics park beyond the railway, and the low Kent bank
 * opposite. Everything is built in code. Scene axes: quay along +x (west), water towards -z (south).
 */
import * as THREE from 'three'
import { lcg } from '../../modules/backdropGeometry'
import { liveryIndexForBox } from '../../modules/boxLivery'
import { createFacadeMaterial } from '../../modules/facadeMaterial'
import type { GroundSite, GroundStore } from '../../modules/groundStore'
import { withGroundDetail } from '../../modules/groundDetail'
import { buildParkedCars } from '../../modules/parkedCars'
import { buildParkedTrucks } from '../../modules/parkedTrucks'
import { CONTAINER_DIMS } from '../../modules/sceneModel'
import { treeMaterials, Trees } from '../../modules/trees'
import { LINE_OWNER_PREFIX } from '../../scenario/lines'
import { QUAY_ABOVE_WATER_M } from '../../scenario/vesselClasses'
import type { SceneryContext, TerminalScenery } from '../sceneryTypes'
import { coastGeometry } from './coast'
import { estateGeometry, workingTracks, type Estate } from './estate'
import { APRON, GATE_GROUND, landGeometry } from './landscape'
import { PLOT_Y } from './logisticsPark'

/** Built once per page: a reset builds a new scene, and `dispose` only frees the GPU's copy of a geometry. */
let built: { land: THREE.BufferGeometry; estate: Estate; coast: ReturnType<typeof coastGeometry> } | null = null
const surroundings = () => (built ??= { land: landGeometry(), estate: estateGeometry(), coast: coastGeometry() })

/** The stacked boxes between the two groups of blocks ([P] seen on the satellite picture, measured; [A] what is in them). */
const GAP_STORE = { x0: 1232, rows: 33, z0: 175, bays: 5, groupPitchM: 82, groups: 3 }
const ROW_M = 2.55
const BAY_M = 12.8

function gapStore(site: GroundSite): GroundStore | null {
  if (site.lines.length === 0) return null
  const random = lcg(53)
  const store: GroundStore = { boxes: [], trailers: [], lines: [] }
  const anyPaint = () => {
    const line = site.lines[Math.floor(random() * site.lines.length)]
    return { line, livery: liveryIndexForBox(`${line}${random()}`, line) }
  }
  for (let group = 0; group < GAP_STORE.groups; group++) {
    let paint = anyPaint()
    for (let row = 0; row < GAP_STORE.rows; row++) {
      // a driving lane after every eleventh row
      if (row % 11 === 10) continue
      if (random() < 0.2) paint = anyPaint()
      const full = random() < 0.8
      for (let bay = 0; bay < GAP_STORE.bays; bay++) {
        const tiers = full ? 2 + Math.floor(random() * 3) : Math.floor(random() * 3)
        let y = 0
        for (let tier = 0; tier < tiers; tier++) {
          const { line, livery } = random() < 0.9 ? paint : anyPaint()
          const { height } = CONTAINER_DIMS['40HC']
          store.boxes.push({
            id: `${LINE_OWNER_PREFIX[line] ?? 'XXXU'}${990000 + store.boxes.length}`, line, livery, size: '40HC',
            x: GAP_STORE.x0 + (row + 0.5) * ROW_M, y: y + height / 2, z: GAP_STORE.z0 + group * GAP_STORE.groupPitchM + (bay + 0.5) * BAY_M, yaw: Math.PI / 2, stacked: true,
          })
          y += height
        }
      }
    }
  }
  return store
}

export const LONDON_GATEWAY_SCENERY: TerminalScenery = {
  kind: 'london-gateway',
  parts: ['land', 'patches', 'estate', 'workingTracks', 'canvey', 'downs', 'parkedTrucks', 'parkedCars', 'trees', 'gateGround', 'eastWater', 'westWater'],
  modelParts: {},
  ownLand: true,
  apronNorthM: -APRON.minX,
  fogFarM: 16000,
  // the silty Thames: green-grey to brown instead of the sea's blue
  waterTint: [2.7, 1, 0.64],
  sunOverWater: true,
  defaultCameraOffset: { x: -60, y: 60, z: 230 },
  groundStore: gapStore,
  build(ctx: SceneryContext): void {
    const track = <T extends { dispose(): void }>(thing: T): T => (ctx.track(thing), thing)
    const { land, estate, coast } = surroundings()
    ctx.add('land', land, withGroundDetail(track(new THREE.MeshLambertMaterial({ vertexColors: true })), 'country'), 0, 0, 0)
    ctx.add('patches', estate.patches, withGroundDetail(track(new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetUnits: -4 })), 'country'), 0, 0, 0).receiveShadow = true
    const facade = track(createFacadeMaterial(ctx.daylight))
    ctx.add('estate', estate.buildings, facade, 0, 0, 0).receiveShadow = true
    ctx.add('workingTracks', workingTracks(ctx.railEndX), facade, 0, 0, 0).receiveShadow = true
    for (const part of ['canvey', 'downs'] as const) ctx.add(part, coast[part], facade, 0, 0, 0)
    ctx.group.add(buildParkedTrucks(estate.trucks, PLOT_Y, track), buildParkedCars(estate.cars, PLOT_Y, track))
    const trees = new Trees(estate.trees, 'broadleaf', treeMaterials(track), track)
    trees.name = 'trees'
    ctx.group.add(trees)
    // the concrete round the gate, beyond the terminal's own apron
    const g = GATE_GROUND
    const ground = new THREE.BoxGeometry(g.maxX - g.minX, 3, g.maxZ - g.minZ)
    ctx.add('gateGround', ground, withGroundDetail(track(new THREE.MeshStandardMaterial({ color: '#9a9c9a', roughness: 0.95 })), 'concrete'), (g.minX + g.maxX) / 2, -1.5, (g.minZ + g.maxZ) / 2).receiveShadow = true
    // the river behind the line of the quay, at both ends of it: the land hides the rest
    const river = (name: string, x0: number, x1: number, depth: number) =>
      (ctx.add(name, new THREE.PlaneGeometry(x1 - x0, depth).rotateX(-Math.PI / 2), ctx.water, (x0 + x1) / 2, -QUAY_ABOVE_WATER_M, depth / 2).receiveShadow = true)
    river('eastWater', -15000, APRON.minX, 4400)
    river('westWater', APRON.maxX, 7000, 900)
  },
}
