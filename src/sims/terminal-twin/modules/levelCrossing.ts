/**
 * The level crossing where the trucks' way out crosses the track (#600): the road rises to the top of the rails, rubber panels lie
 * between and beside them, and each side of the road has a signal with a St Andrew's cross and two red lamps that flash in turn from
 * the moment a train has the crossing to itself until it has passed. [A] in place, size and shape: the cross and the red
 * flashing lamps are what Spanish crossings have, but no measured drawing of the post was found, so it copies no named make.
 * The road's shape and how it lifts the trucks: `crossingRise.ts`.
 */
import * as THREE from 'three'
import { crossingRiseM, EDGE_M, PANEL_HALF_M, PANEL_Y, RAMP_M, ROAD_Y, type LevelCrossing } from './crossingRise'
import { glowTexture } from './glowTexture'
import { withGroundDetail } from './groundDetail'
import { RailKit } from './railKit'

const POST = '#8d9294', BLACK = '#17191b', WHITE = '#e4e2da', RED = '#b3261e'
/** From the middle of the outer lanes to the signals (m). */
const SIGNAL_M = 4.2
/** Before the track (m): the signals, and the line trucks stop at. */
const SIGNAL_BEFORE_M = 5
const STOP_LINE_BEFORE_M = 6.5
const LAMP = { y: 2.35, asideM: 0.32, ahead: 0.13 }
/** How long one lamp shines before the other (s). */
const FLASH_S = 0.5

export class LevelCrossingView {
  readonly group = new THREE.Group()
  private readonly lamps: THREE.MeshBasicMaterial[] = []
  private readonly glows: THREE.Sprite[] = []

  constructor(crossing: LevelCrossing, laneXs: readonly number[], track: <T extends { dispose(): void }>(thing: T) => T) {
    const { x0, x1, trackZ } = crossing
    const [west, east] = [x0 - EDGE_M, x1 + EDGE_M]
    const mesh = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
      const m = new THREE.Mesh(track(geometry), track(material))
      m.receiveShadow = true
      this.group.add(m)
      return m
    }
    const road = track(withGroundDetail(new THREE.MeshStandardMaterial({ color: '#4a4d52', roughness: 0.95 }), 'asphalt'))
    for (const side of [-1, 1]) {
      // the ramp, and its two flanks down to the ground
      const near = trackZ + side * PANEL_HALF_M
      const far = near + side * RAMP_M
      const top = [[west, PANEL_Y, near], [east, PANEL_Y, near], [east, ROAD_Y, far], [west, ROAD_Y, far]]
      // wound so that both ramps face up: a back face would turn its normal down and go black
      if (side < 0) top.reverse()
      const faces = [top, ...[west, east].map((x) => [[x, 0, near], [x, PANEL_Y, near], [x, ROAD_Y, far], [x, 0, far]])]
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(faces.flatMap((f) => [f[0], f[2], f[1], f[0], f[3], f[2]].flat()), 3))
      g.setAttribute('uv', new THREE.Float32BufferAttribute(faces.flatMap((f) => [f[0], f[2], f[1], f[0], f[3], f[2]].flatMap((p) => [p[0] / 4, p[2] / 4])), 2))
      g.computeVertexNormals()
      // the flanks are seen from both sides
      road.side = THREE.DoubleSide
      const normals = g.getAttribute('normal')
      for (let i = 0; i < 6; i++) normals.setXYZ(i, 0, 1, 0)
      mesh(g, road)
    }
    const kit = new RailKit(true)
    // rubber panels between the rails and beside them, with a joint every 1.8 m; the gaps beside the rails are for the wheels' flanges
    const gauge = 1.435
    const slabs: [z: number, d: number][] = [[0, gauge - 0.14], ...[-1, 1].map((s): [number, number] => [s * ((gauge / 2 + 0.08 + PANEL_HALF_M) / 2), PANEL_HALF_M - gauge / 2 - 0.08])]
    const n = Math.round((east - west) / 1.8)
    for (let i = 0; i < n; i++) {
      const w = (east - west) / n
      for (const [z, d] of slabs) kit.box(w - 0.02, 0.12, d, [west + (i + 0.5) * w, PANEL_Y - 0.06, trackZ + z], i % 2 ? '#3a3c3e' : '#414345', [0, 0, 0], 0)
    }
    kit.box(east - west, 0.05, 2 * PANEL_HALF_M, [(west + east) / 2, 0.1, trackZ], '#1c1d1e', [0, 0, 0], 0)
    // trucks come from the water side only: a stop line on every lane, and the signals before the track
    for (const x of laneXs) kit.box(3, 0.01, 0.35, [x, crossingRiseM(crossing, x, trackZ - STOP_LINE_BEFORE_M) + ROAD_Y + 0.012, trackZ - STOP_LINE_BEFORE_M], WHITE, [0, 0, 0], 0)
    const map = glowTexture()
    for (const x of [x0 - SIGNAL_M, x1 + SIGNAL_M]) {
      const z = trackZ - SIGNAL_BEFORE_M
      kit.box(0.6, 0.25, 0.6, [x, 0.1, z], '#9b9a93', [0, 0, 0], 0)
      kit.cyl(0.05, 0.06, 3.5, [x, 1.95, z], POST, 'y', 12)
      // the cross: two white arms with red ends, facing the trucks
      for (const s of [-1, 1]) {
        kit.at([x, 3.2, z - 0.08], [0, 0, s * 0.62], () => {
          kit.box(1.2, 0.16, 0.025, [0, 0, s * 0.014], WHITE, [0, 0, 0], 0)
          for (const end of [-1, 1]) kit.box(0.28, 0.165, 0.03, [end * 0.47, 0, s * 0.014], RED, [0, 0, 0], 0)
        })
      }
      // the lamps on their black board with a white edge
      kit.box(1.16, 0.56, 0.03, [x, LAMP.y, z - 0.07], WHITE, [0, 0, 0], 0)
      kit.box(1.08, 0.48, 0.035, [x, LAMP.y, z - 0.075], BLACK, [0, 0, 0], 0)
      kit.box(0.5, 0.75, 0.32, [x, 0.95, z + 0.24], POST, [0, 0, 0], 0)
      ;[-1, 1].forEach((s, i) => {
        const at: [number, number, number] = [x + s * LAMP.asideM, LAMP.y, z - LAMP.ahead]
        kit.cyl(0.17, 0.17, 0.08, [at[0], at[1], at[2] + 0.02], BLACK, 'z', 18)
        kit.box(0.36, 0.02, 0.24, [at[0], at[1] + 0.17, at[2] - 0.08], BLACK, [0.12, 0, 0], 0)
        this.lamps[i] ??= track(new THREE.MeshBasicMaterial())
        const lens = new THREE.Mesh(track(new THREE.CircleGeometry(0.13, 20).rotateY(Math.PI)), this.lamps[i])
        lens.position.set(at[0], at[1], at[2] - 0.03)
        this.group.add(lens)
        if (!map) return
        const glow = new THREE.Sprite(track(new THREE.SpriteMaterial({ map, color: '#ff2a1c', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })))
        glow.position.set(at[0], at[1], at[2] - 0.12)
        glow.scale.setScalar(1.1)
        glow.userData.lamp = i
        this.glows.push(glow)
        this.group.add(glow)
      })
    }
    mesh(kit.geometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0.05 })).castShadow = true
    if (map) track(map)
    this.update(0, false)
  }

  /** `closed`: a train has the crossing. */
  update(t: number, closed: boolean): void {
    const shining = closed ? Math.floor(t / FLASH_S) % 2 : -1
    this.lamps.forEach((m, i) => m.color.set(i === shining ? '#ff2a1c' : '#2a0705'))
    for (const g of this.glows) g.visible = g.userData.lamp === shining
  }
}
