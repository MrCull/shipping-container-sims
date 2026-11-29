/**
 * Lock & Load thin Three.js renderer: the stylised STS crane, the feeder with bay 14 and the quay, seen from the
 * side along the quay with a long lens and from the operator's cab looking down. It only draws the engine state
 * (`frame`); it owns no rules. Ported from the prototype's `buildCrane`, `buildWorld`, container canvas atlas and
 * `liveRender` cameras (docs/prototypes/lock-and-load/): scissor viewports for the split, a second camera for the
 * cab pass, one shadow map update per frame. Layout and camera numbers come from the pure `viewLayout.ts`.
 */
import * as T from 'three'
import type { BoxKind, ShiftState } from '../types/engine'
import {
  BOOM_Y,
  BOX_H,
  BOX_L,
  BOX_L_20,
  BOX_W,
  CHASSIS_TOP,
  DECK_Y,
  END_Z,
  HEADBLOCK_TO_BOTTOM,
  HULL_X0,
  HULL_X1,
  LANDSIDE_LEG_X,
  ROW_X,
  SHEAVE_Y,
  SHIP_CX,
  TRUCK_X,
  WATERSIDE_LEG_X,
} from './geometry'
import { seededRandom, TELESCOPE_TIME } from './engine'
import { edgePointer, surfaceBelow } from './guidance'
import {
  aimCamera,
  BLEND_S,
  cabCentreX,
  cabZoomTarget,
  createQualityGovernor,
  DEFAULT_VIEW_MODE,
  easeInOut,
  easeToward,
  focusX,
  focusY,
  layoutViews,
  QUALITY_TIERS,
  splitRatioTarget,
  type CameraAim,
  type ViewLayout,
  type ViewMode,
} from './viewLayout'

const WL = WATERSIDE_LEG_X
const LL = LANDSIDE_LEG_X
const LZ = 9
const BY = BOOM_Y
const PY = SHEAVE_Y
/** Bay centres along the ship; index 3 is the working bay 14 at z 0. */
const BAY_Z = [-40.5, -27, -13.5, 0, 13.5, 27]
const PAL = {
  crane: 0xffb21f,
  craneDark: 0x2d3540,
  white: 0xf2f3ef,
  glass: 0x2b4d6e,
  quay: 0xe6d8bd,
  asphalt: 0x6c7078,
  lineY: 0xffcf3d,
  lineW: 0xf4f4ef,
  water: 0x2a90cd,
  hull: 0x23416c,
  boot: 0xcc4335,
  hatch: 0x5f8175,
  rail: 0x4a4f57,
  rope: 0x22262c,
  grey: 0x9aa3ab,
  sky: 0xd8eef9,
}
/** How a job's box kind looks: a hot box is a red dry box (its timer is a HUD tag), a standard box blue. */
const LOOK: Record<BoxKind, [BoxKind, number]> = {
  std: ['std', 0x2f6fd6],
  hot: ['std', 0xe04a3a],
  reefer: ['reefer', 0],
  hazard: ['hazard', 0xf08a24],
}
const BOX_COLOURS = [0x2f6fd6, 0xe04a3a, 0x2fa36a, 0xf08a24, 0x1f9fb0, 0xc8382d, 0x2a58a6, 0xe2ad1f, 0x7b8a99]
const OTHER_BAYS = [
  [3, 3, 4, 4, 3, 3],
  [2, 3, 3, 3, 3, 2],
  [1, 2, 2, 3, 2, 1],
  null,
  [0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0],
]

const M = (c: number, o: T.MeshStandardMaterialParameters = {}) =>
  new T.MeshStandardMaterial({ color: c, roughness: 0.8, metalness: 0, ...o })

function box(parent: T.Object3D, mat: T.Material, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, cast = true): T.Mesh {
  const m = new T.Mesh(new T.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), mat)
  m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
  m.castShadow = cast
  m.receiveShadow = true
  parent.add(m)
  return m
}
function beam(parent: T.Object3D, mat: T.Material, a: [number, number, number], b: [number, number, number], w: number, h: number): void {
  const A = new T.Vector3(...a)
  const B = new T.Vector3(...b)
  const m = new T.Mesh(new T.BoxGeometry(w, h, A.distanceTo(B)), mat)
  m.position.copy(A).add(B).multiplyScalar(0.5)
  m.lookAt(B)
  m.castShadow = true
  m.receiveShadow = true
  parent.add(m)
}
function shade(hex: number, f: number): string {
  const c = new T.Color(hex)
  if (f <= 1) c.multiplyScalar(f)
  else c.lerp(new T.Color(1, 1, 1), f - 1)
  return '#' + c.getHexString()
}

/** One box geometry whose UVs map into a 512 x 256 atlas: long sides, door ends and roof. */
function boxGeometry(): T.BoxGeometry {
  const g = new T.BoxGeometry(BOX_W, BOX_H, BOX_L)
  const p = g.attributes.position!
  const uv = g.attributes.uv!
  for (let f = 0; f < 6; f++)
    for (let k = 0; k < 4; k++) {
      const i = f * 4 + k
      const xn = (p.getX(i) + BOX_W / 2) / BOX_W
      const yn = (p.getY(i) + BOX_H / 2) / BOX_H
      const zn = (p.getZ(i) + BOX_L / 2) / BOX_L
      let U: number
      let V: number
      if (f < 2) {
        U = zn
        V = 1 - (112 * (1 - yn)) / 256
      } else if (f < 4) {
        U = (256 + zn * 256) / 512
        V = 1 - (112 + xn * 56) / 256
      } else {
        const off = f === 4 ? 128 : 0
        U = (off + xn * 128) / 512
        V = 1 - (112 + (1 - yn) * 128) / 256
      }
      uv.setXY(i, U, V)
    }
  uv.needsUpdate = true
  return g
}

function boxTexture(kind: BoxKind, color: number): T.CanvasTexture {
  const cv = document.createElement('canvas')
  cv.width = 512
  cv.height = 256
  const g = cv.getContext('2d')!
  const base = kind === 'reefer' ? 0xeef1f4 : color
  const sh = (f: number) => shade(base, f)
  const dark = '#262b31'
  g.fillStyle = sh(1)
  g.fillRect(0, 0, 512, 256)
  const n = 36
  const w = 512 / n
  for (let i = 0; i < n; i++) {
    g.fillStyle = sh(0.84)
    g.fillRect(i * w + w * 0.6, 10, w * 0.28, 92)
    g.fillStyle = sh(1.1)
    g.fillRect(i * w + w * 0.08, 10, w * 0.22, 92)
  }
  g.fillStyle = sh(0.6)
  g.fillRect(0, 0, 512, 10)
  g.fillRect(0, 102, 512, 10)
  g.fillRect(0, 0, 10, 112)
  g.fillRect(502, 0, 10, 112)
  g.fillStyle = dark
  for (const [x, y] of [[0, 0], [494, 0], [0, 96], [494, 96]] as const) g.fillRect(x, y, 18, 16)
  if (kind === 'reefer') {
    g.fillStyle = '#2f78d6'
    g.fillRect(14, 30, 6, 52)
    g.fillRect(492, 30, 6, 52)
    g.strokeStyle = '#2f78d6'
    g.lineWidth = 5
    for (let a = 0; a < 3; a++) {
      const an = (a * Math.PI) / 3
      g.beginPath()
      g.moveTo(256 - 18 * Math.cos(an), 56 - 18 * Math.sin(an))
      g.lineTo(256 + 18 * Math.cos(an), 56 + 18 * Math.sin(an))
      g.stroke()
    }
  }
  const door = (ox: number, machinery: boolean) => {
    g.fillStyle = sh(0.95)
    g.fillRect(ox, 112, 128, 128)
    g.fillStyle = sh(0.6)
    g.fillRect(ox, 112, 128, 8)
    g.fillRect(ox, 232, 128, 8)
    g.fillRect(ox, 112, 8, 128)
    g.fillRect(ox + 120, 112, 8, 128)
    if (machinery) {
      g.fillStyle = '#3a4048'
      g.fillRect(ox + 14, 126, 100, 96)
      g.fillStyle = '#4c535c'
      for (let y = 132; y < 218; y += 8) g.fillRect(ox + 18, y, 92, 4)
      g.fillStyle = '#242930'
      g.beginPath()
      g.arc(ox + 42, 160, 16, 0, 7)
      g.arc(ox + 86, 160, 16, 0, 7)
      g.fill()
      g.fillStyle = '#7dffc9'
      g.fillRect(ox + 48, 198, 32, 10)
    } else {
      g.fillStyle = sh(0.6)
      g.fillRect(ox + 62, 112, 4, 128)
      g.fillStyle = sh(0.72)
      for (const x of [22, 44, 84, 106]) g.fillRect(ox + x - 2, 120, 4, 112)
    }
    g.fillStyle = dark
    for (const [x, y] of [[0, 112], [112, 112], [0, 224], [112, 224]] as const) g.fillRect(ox + x, y, 16, 16)
  }
  door(0, false)
  door(128, kind === 'reefer')
  g.fillStyle = sh(0.93)
  g.fillRect(256, 112, 256, 56)
  g.fillStyle = sh(0.82)
  for (let x = 264; x < 508; x += 12) g.fillRect(x, 116, 3, 48)
  g.fillStyle = sh(0.6)
  g.fillRect(256, 112, 256, 4)
  g.fillRect(256, 164, 256, 4)
  const tex = new T.CanvasTexture(cv)
  tex.colorSpace = T.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

interface Crane {
  group: T.Group
  steel: T.Group
  trolley: T.Group
  hoist: T.Group
  load: T.Group
  ropes: T.Mesh[]
  lights: T.MeshStandardMaterial
  near: T.MeshStandardMaterial[]
  cab: T.Mesh[]
  /** The telescoping spreader (LL12): its fore and aft end beams (with their twistlock lights) slide in and out, the
   * side beams stretch with them. */
  tele: { ends: T.Group[]; sides: T.Mesh[] }
}

/** Half the spreader length (m) at full 40 ft, and the spreader half length for a box length class. */
const SPREADER_HALF_40 = 6.1
const spreaderHalf = (len: number) => (len === 20 ? SPREADER_HALF_40 - (BOX_L - BOX_L_20) / 2 : SPREADER_HALF_40)
/** The spreader's half length (m) this state: eased while it telescopes (`TELESCOPE_TIME` in modules/engine.ts). */
export function spreaderHalfLength(sp: ShiftState['spreader'], telescopeS: number): number {
  const from = spreaderHalf(sp.length)
  if (!sp.telescope) return from
  const p = Math.max(0, Math.min(1, 1 - sp.telescope.left / telescopeS))
  const e = p * p * (3 - 2 * p)
  return from + (spreaderHalf(sp.telescope.to) - from) * e
}

function buildCrane(): Crane {
  const g = new T.Group()
  const steel = new T.Group()
  g.add(steel)
  const mY = M(PAL.crane, { roughness: 0.55 })
  const mD = M(PAL.craneDark, { roughness: 0.7 })
  const mW = M(PAL.white)
  const mG = M(PAL.glass, { roughness: 0.25, metalness: 0.2 })
  const mYn = M(PAL.crane, { roughness: 0.55 })
  const mDn = M(PAL.craneDark, { roughness: 0.7 })
  for (const x of [WL, LL])
    for (const z of [-LZ, LZ]) {
      const y = z > 0 ? mYn : mY
      const d = z > 0 ? mDn : mD
      box(steel, d, x - 0.95, x + 0.95, 0.45, 1.4, z - 2.7, z + 2.7)
      box(steel, d, x - 0.6, x + 0.6, 0, 0.6, z - 2.5, z - 0.5)
      box(steel, d, x - 0.6, x + 0.6, 0, 0.6, z + 0.5, z + 2.5)
      box(steel, y, x - 0.8, x + 0.8, 1.4, BY + 2.2, z - 0.8, z + 0.8)
    }
  for (const z of [-LZ, LZ]) {
    const y = z > 0 ? mYn : mY
    box(steel, y, LL, WL, 11, 12.4, z - 0.6, z + 0.6)
    box(steel, y, LL - 0.8, WL + 0.8, BY, BY + 2.2, z - 0.75, z + 0.75)
  }
  for (const x of [WL, LL]) box(steel, mY, x - 0.9, x + 0.9, BY, BY + 2.2, -LZ, LZ)
  beam(steel, mY, [LL, 12.4, -LZ], [LL, BY, 0], 0.7, 0.7)
  beam(steel, mYn, [LL, 12.4, LZ], [LL, BY, 0], 0.7, 0.7)
  for (const z of [-3.2, 3.2]) {
    box(steel, mY, -48, WL + 0.4, BY, BY + 2.2, z - 0.55, z + 0.55)
    box(steel, mD, -47, WL + 0.2, BY + 2.2, BY + 2.4, z - 0.18, z + 0.18)
  }
  const boom = new T.Group()
  boom.position.set(WL + 0.6, BY + 1.1, 0)
  steel.add(boom)
  for (const z of [-3.2, 3.2]) {
    box(boom, mY, 0.2, 34 - WL - 0.6, -0.9, 1.1, z - 0.55, z + 0.55)
    box(boom, mD, 0.2, 33.5 - WL - 0.6, 1.1, 1.3, z - 0.18, z + 0.18)
  }
  box(boom, mY, 33.2 - WL - 0.6, 34 - WL - 0.6, -0.9, 1.1, -3.2, 3.2)
  for (const s of [-1, 1]) {
    beam(steel, mY, [WL, BY + 2.2, s * 3.6], [-9, 50, s * 2.4], 0.9, 0.9)
    beam(steel, mY, [-16, BY + 2.2, s * 3.6], [-9, 50, s * 2.4], 0.9, 0.9)
    beam(steel, mD, [-9, 50, s * 2.4], [14, BY + 2.2, s * 3.2], 0.32, 0.32)
    beam(steel, mD, [-9, 50, s * 2.4], [33, BY + 2.2, s * 3.2], 0.32, 0.32)
    beam(steel, mD, [-9, 50, s * 2.4], [-46, BY + 2.2, s * 3.2], 0.38, 0.38)
  }
  box(steel, mY, -9.7, -8.3, 49.3, 51, -3, 3)
  box(steel, mW, -47.5, -37, BY + 2.2, BY + 7.2, -5, 5)
  box(steel, mD, -47.8, -36.7, BY + 7.2, BY + 7.7, -5.3, 5.3)
  box(steel, mY, -47.6, -36.9, BY + 2.2, BY + 3.1, -5.05, 5.05)
  const trolley = new T.Group()
  steel.add(trolley)
  box(trolley, mY, -2.6, 2.6, BY + 2.4, BY + 3.9, -4.2, 4.2)
  box(trolley, mD, -2.7, 2.7, BY + 3.9, BY + 4.2, -4.3, 4.3)
  // The operator's cab, hidden from its own (cab) view.
  const cab = [
    box(trolley, mD, -0.3, 0.3, BY - 0.6, BY + 2.4, 5.1, 5.7),
    box(trolley, mW, -1.4, 1.4, BY - 3.5, BY - 0.6, 4.4, 6.6),
    box(trolley, mG, -1.46, 1.46, BY - 2.8, BY - 1.3, 4.34, 6.66, false),
  ]
  // Hoist: headblock and spreader, origin at the headblock top.
  const hoist = new T.Group()
  g.add(hoist)
  const mS = M(PAL.crane, { roughness: 0.55 })
  const mSD = M(PAL.craneDark, { roughness: 0.7 })
  box(hoist, mSD, -1, 1, -0.7, 0, -1.8, 1.8)
  box(hoist, mS, -1.22, 1.22, -1.15, -0.7, -1.6, 1.6)
  const sides = [
    box(hoist, mS, -1.22, -0.84, -1.15, -0.78, -6.1, 6.1),
    box(hoist, mS, 0.84, 1.22, -1.15, -0.78, -6.1, 6.1),
    box(hoist, mSD, -0.6, 0.6, -1.05, -0.85, -5.55, 5.55),
  ]
  const lights = new T.MeshStandardMaterial({ color: 0x3a3f46, emissive: 0x000000, roughness: 0.4 })
  const ends = [-1, 1].map((sz) => {
    const e = new T.Group()
    hoist.add(e)
    box(e, mS, -1.22, 1.22, -1.15, -0.72, sz < 0 ? -6.1 : 5.55, sz < 0 ? -5.55 : 6.1)
    for (const sx of [-1, 1]) box(e, lights, sx - 0.16, sx + 0.16, -0.72, -0.42, sz * 5.82 - 0.16, sz * 5.82 + 0.16, false)
    return e
  })
  const load = new T.Group()
  load.position.y = -HEADBLOCK_TO_BOTTOM - BOX_H / 2
  hoist.add(load)
  const ropes: T.Mesh[] = []
  const rm = M(PAL.rope, { roughness: 0.5 })
  const rg = new T.CylinderGeometry(0.07, 0.07, 1, 5)
  for (let i = 0; i < 4; i++) {
    const r = new T.Mesh(rg, rm)
    r.castShadow = true
    g.add(r)
    ropes.push(r)
  }
  return { group: g, steel, trolley, hoist, load, ropes, lights, near: [mYn, mDn], cab, tele: { ends, sides } }
}

const _a = new T.Vector3()
const _b = new T.Vector3()
const _d = new T.Vector3()
const _up = new T.Vector3(0, 1, 0)
function poseCrane(c: Crane, tx: number, bx: number, hb: number): void {
  c.trolley.position.x = tx
  c.hoist.position.set(bx, hb, 0)
  let i = 0
  for (const dz of [-1.5, 1.5])
    for (const dx of [-0.9, 0.9]) {
      _a.set(tx + dx, PY, dz)
      _b.set(bx + dx * 0.8, hb, dz)
      const r = c.ropes[i++]!
      _d.copy(_b).sub(_a)
      const len = _d.length()
      r.position.copy(_a).add(_b).multiplyScalar(0.5)
      r.scale.set(1, len, 1)
      r.quaternion.setFromUnitVectors(_up, _d.normalize())
    }
}

/** Where the player is heading (the engine's `guideTarget`): x, landing surface height, and the ship row or null
 * for the truck. The ghost box shows there while carrying; the pick frame round the box to lift while empty. */
export interface SceneTarget {
  x: number
  surface: number
  row: number | null
  /** A 20 ft cell's end along the quay (m from the 40 ft bay centre), or absent. */
  z?: number
}
/** The thinned guidance the renderer places this frame (modules/guidance.ts decides what shows). */
export interface SceneGuides {
  /** The "where it settles" marker under the trolley, or null. */
  settle: { x: number; y: number } | null
  /** The dashed travel line's height (box underside), or null. */
  travelY: number | null
  /** Nudge arrows beside the box: the direction to move, or null. */
  nudge: 'left' | 'right' | null
  /** Place the edge pointer when the target is off screen. */
  edge: boolean
}
/** The view layout plus screen anchors (CSS pixels from the canvas top-left): the carried box's top in the primary
 * pass (hot-box tag), the nudge arrows per pass (side first, cab second in split), and the edge pointer. */
export type SceneLayout = ViewLayout & {
  boxAt: { x: number; y: number } | null
  nudgeAt: { x: number; y: number; cab: boolean }[]
  edgeAt: { x: number; y: number; angle: number } | null
}

export interface CraneScene {
  /**
   * Draws the state in `mode` (split by default) and returns the view layout, whose `cabPanel` is where the cab HUD
   * goes (CSS pixels from the top-left of the canvas). `dt` (s) eases the cameras and feeds the quality tiers.
   */
  frame(state: ShiftState, target: SceneTarget | null, dt: number, mode?: ViewMode, guides?: SceneGuides): SceneLayout | null
  /** The current quality tier index into `QUALITY_TIERS` (0 is best). */
  qualityTier(): number
  dispose(): void
}

/** Frees every geometry, material and texture (any texture a material holds, such as `map`) under `roots`, plus the
 * `extra` materials, each exactly once even when shared. The scene is rebuilt on every level change, so anything it
 * made and this misses leaks GPU memory. */
export function disposeObjects(roots: readonly T.Object3D[], extra: readonly T.Material[] = []): void {
  const geometries = new Set<T.BufferGeometry>()
  const materials = new Set<T.Material>(extra)
  const textures = new Set<T.Texture>()
  for (const root of roots) {
    root.traverse((o) => {
      const { geometry, material } = o as Partial<T.Mesh>
      if (geometry) geometries.add(geometry)
      if (material) for (const m of Array.isArray(material) ? material : [material]) materials.add(m)
    })
  }
  for (const m of materials) for (const v of Object.values(m)) if (v instanceof T.Texture) textures.add(v)
  for (const g of geometries) g.dispose()
  for (const m of materials) m.dispose()
  for (const t of textures) t.dispose()
}

/** Builds the world on `canvas` and returns the per-frame renderer. */
/** `deckKinds`: start-bay boxes a discharge job takes off (a hazardous box is drawn as one before it is lifted). */
export function createCraneScene(
  canvas: HTMLCanvasElement,
  loadKind: BoxKind,
  startBay: readonly number[],
  deckKinds: readonly { row: number; tier: number; kind: BoxKind }[] = [],
): CraneScene {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFSoftShadowMap
  renderer.setClearColor(PAL.sky)
  const scene = new T.Scene()
  scene.background = new T.Color(PAL.sky)
  scene.fog = new T.Fog(PAL.sky, 170, 380)
  scene.add(new T.HemisphereLight(0xe2f2ff, 0xd8c6a0, 2.4))
  const sun = new T.DirectionalLight(0xfff0d8, 2.6)
  sun.position.set(-30, 90, 55)
  sun.target.position.set(0, 0, -8)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  Object.assign(sun.shadow.camera, { left: -80, right: 80, top: 80, bottom: -80, near: 10, far: 260 })
  sun.shadow.bias = -0.0006
  sun.shadow.normalBias = 0.03
  scene.add(sun, sun.target)

  const geo = boxGeometry()
  const mats = new Map<string, T.MeshStandardMaterial>()
  const boxMat = (kind: BoxKind, color: number) => {
    const key = `${kind}:${color}`
    let m = mats.get(key)
    if (!m) {
      m = new T.MeshStandardMaterial({ map: boxTexture(kind, color), roughness: 0.72, metalness: 0.05 })
      mats.set(key, m)
    }
    return m
  }
  const makeBox = (kind: BoxKind, color: number) => {
    const m = new T.Mesh(geo, boxMat(kind, color))
    m.castShadow = true
    m.receiveShadow = true
    return m
  }

  // Water and quay.
  const water = new T.Mesh(new T.PlaneGeometry(1400, 1400), M(PAL.water, { roughness: 0.35, metalness: 0.05 }))
  water.rotation.x = -Math.PI / 2
  water.position.set(300, -2.2, 0)
  water.receiveShadow = true
  scene.add(water)
  box(scene, M(PAL.quay), -180, 0, -4, 0, -260, 260, false)
  const mDk = M(0x23272d)
  box(scene, M(0xf3ead6), -1.2, 0, 0, 0.06, -260, 260, false)
  for (let z = -250; z <= 250; z += 16) box(scene, mDk, 0, 0.55, -2, -0.3, z - 0.8, z + 0.8)
  for (const x of [WL, LL]) box(scene, M(PAL.rail), x - 0.32, x + 0.32, 0, 0.07, -260, 260, false)
  box(scene, M(PAL.asphalt, { roughness: 0.95 }), -28.75, -6.75, 0, 0.03, -260, 260, false)
  const mLY = M(PAL.lineY)
  const mLW = M(PAL.lineW)
  for (const x of [-28.6, -6.9]) box(scene, mLY, x - 0.12, x + 0.12, 0, 0.05, -260, 260, false)
  for (const x of [-23.25, -17.75, -12.25]) for (let z = -250; z < 250; z += 7) box(scene, mLW, x - 0.1, x + 0.1, 0, 0.05, z, z + 3.5, false)

  // Yard stacks behind the crane (instanced per colour).
  const rand = seededRandom(7)
  const per = new Map<number, [number, number, number][]>()
  for (let xi = 0; xi < 12; xi++)
    for (let bz = -6; bz <= 6; bz++) {
      const h = Math.floor(rand() * 5)
      for (let t = 0; t < h; t++) {
        const c = BOX_COLOURS[Math.floor(rand() * BOX_COLOURS.length)]!
        if (!per.has(c)) per.set(c, [])
        per.get(c)!.push([-46 - xi * 2.75, BOX_H / 2 + t * BOX_H, bz * 13.5])
      }
    }
  const dummy = new T.Object3D()
  for (const [c, list] of per) {
    const im = new T.InstancedMesh(geo, boxMat('std', c), list.length)
    list.forEach((p, i) => {
      dummy.position.set(...p)
      dummy.updateMatrix()
      im.setMatrixAt(i, dummy.matrix)
    })
    im.castShadow = true
    im.receiveShadow = true
    scene.add(im)
  }

  // Ship: hull, boot topping, sheer strip, hatch covers, deck house.
  const ship = new T.Group()
  scene.add(ship)
  const mH = M(PAL.hull, { roughness: 0.6 })
  const mB = M(PAL.boot, { roughness: 0.6 })
  const mW = M(PAL.white)
  box(ship, mH, HULL_X0, HULL_X1, -1.2, 2.6, -62, 34)
  box(ship, mB, HULL_X0 + 0.02, HULL_X1 - 0.02, -6, -1.2, -62, 34)
  box(ship, mW, HULL_X0 - 0.04, HULL_X1 + 0.04, 2.6, 3.0, -62, 34)
  box(ship, M(0x8d978f), HULL_X0 + 0.4, HULL_X1 - 0.4, 2.9, 3.0, -61, 40, false)
  const mHt = M(PAL.hatch, { roughness: 0.7 })
  for (const z of BAY_Z) box(ship, mHt, 6, 24, 3.0, DECK_Y, z - 6.4, z + 6.4)
  for (const z of [-47.25, -33.75, -20.25, -6.75, 6.75, 20.25]) box(ship, M(PAL.grey), 6, 24, 3.0, 3.5, z - 0.25, z + 0.25)
  const mDG = M(0x1f3346, { roughness: 0.25 })
  box(ship, mW, 7, 23, 3.0, 19, -61, -52)
  box(ship, mDG, 6.9, 23.1, 16.1, 17.6, -61.1, -51.9, false)
  box(ship, mW, 4.4, 25.6, 19, 19.6, -58.5, -54.5)
  box(ship, mH, 12.5, 17.5, 19, 25, -61.6, -57.6)
  box(ship, mW, SHIP_CX - 0.25, SHIP_CX + 0.25, 3, 13, 44.5, 45)
  const crand = seededRandom(11)
  OTHER_BAYS.forEach((bay, bi) => {
    if (!bay) return
    bay.forEach((h, ri) => {
      for (let t = 0; t < h; t++) {
        const m = makeBox('std', BOX_COLOURS[Math.floor(crand() * BOX_COLOURS.length)]!)
        m.position.set(ROW_X[ri]!, DECK_Y + BOX_H / 2 + t * BOX_H, BAY_Z[bi]!)
        ship.add(m)
      }
    })
  })
  const bayCargo = new T.Group()
  scene.add(bayCargo)
  const bayColours = [0xe04a3a, 0x2fa36a, 0xf08a24, 0x2f6fd6, 0xe2ad1f, 0x1f9fb0]
  let shownBay = ''
  /** Boxes placed this level keep the look they were carried with (`row,tier` to kind). */
  const placedKinds = new Map<string, BoxKind>()
  for (const d of deckKinds) if (d.kind !== 'std') placedKinds.set(`${d.row},${d.tier}`, d.kind)
  let carried: BoxKind = loadKind
  const syncBay = (bay: number[], twenties: ShiftState['twenties']) => {
    const key = bay.join(',') + '|' + twenties.length
    if (key === shownBay) return
    shownBay = key
    bayCargo.clear()
    bay.forEach((h, ri) => {
      for (let t = 0; t < h; t++) {
        // A tier of 20 ft boxes (LL12): each box half length at its end of the bay.
        const halves = twenties.filter((w) => w.row === ri && w.tier === t)
        for (const end of halves.length ? halves.map((w) => w.end) : [null]) {
          const placed = t >= (startBay[ri] ?? 0)
          const key = end ? `${ri},${t},${end}` : `${ri},${t}`
          if (placed && !placedKinds.has(key)) placedKinds.set(key, carried)
          const kind = placedKinds.get(key)
          const m = placed || kind ? makeBox(...LOOK[kind ?? 'std']) : makeBox('std', bayColours[(ri + t) % bayColours.length]!)
          m.position.set(ROW_X[ri]!, DECK_Y + BOX_H / 2 + t * BOX_H, end ? (end === 'aft' ? END_Z : -END_Z) : 0)
          if (end) m.scale.z = BOX_L_20 / BOX_L
          bayCargo.add(m)
        }
      }
    })
  }

  // Destination guidance: white with dark outlines, never a cargo colour (prototype `buildWorld` guides).
  const whiteM = new T.MeshBasicMaterial({ color: 0xffffff })
  const darkM = new T.MeshBasicMaterial({ color: 0x1b2838 })
  /** A box-edge wireframe of thin bars, `w` by `h` by `d`, bar thickness `t`. */
  const wire = (w: number, h: number, d: number, t: number, mat: T.Material): T.Group => {
    const g = new T.Group()
    const bar = (sx: number, sy: number, sz: number, x: number, y: number, z: number) => {
      const m = new T.Mesh(new T.BoxGeometry(sx, sy, sz), mat)
      m.position.set(x, y, z)
      g.add(m)
    }
    for (const y of [-h / 2, h / 2]) for (const x of [-w / 2, w / 2]) bar(t, t, d + t, x, y, 0)
    for (const y of [-h / 2, h / 2]) for (const z of [-d / 2, d / 2]) bar(w + t, t, t, 0, y, z)
    for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) bar(t, h, t, x, 0, z)
    return g
  }
  // Ghost box where the box will sit; pick frame round the box to lift.
  const ghost = new T.Group()
  ghost.add(
    new T.Mesh(
      new T.BoxGeometry(BOX_W, BOX_H, BOX_L),
      new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.16, depthWrite: false }),
    ),
  )
  ghost.add(wire(BOX_W + 0.14, BOX_H + 0.14, BOX_L + 0.14, 0.16, darkM), wire(BOX_W + 0.1, BOX_H + 0.1, BOX_L + 0.1, 0.11, whiteM))
  scene.add(ghost)
  const pick = new T.Group()
  pick.add(wire(BOX_W + 0.5, BOX_H + 0.5, BOX_L + 0.5, 0.16, darkM), wire(BOX_W + 0.46, BOX_H + 0.46, BOX_L + 0.46, 0.11, whiteM))
  scene.add(pick)
  // Four thin white corner posts rising from the cell, fading out upwards (side views only).
  const postCanvas = document.createElement('canvas')
  postCanvas.width = 4
  postCanvas.height = 128
  const pctx = postCanvas.getContext('2d')
  if (pctx) {
    const gr = pctx.createLinearGradient(0, 0, 0, 128)
    gr.addColorStop(0, 'rgba(255,255,255,0)')
    gr.addColorStop(1, 'rgba(255,255,255,1)')
    pctx.fillStyle = gr
    pctx.fillRect(0, 0, 4, 128)
  }
  const postMat = new T.MeshBasicMaterial({ map: new T.CanvasTexture(postCanvas), transparent: true, depthWrite: false })
  const posts = new T.Group()
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const m = new T.Mesh(new T.BoxGeometry(0.12, 7, 0.12), postMat)
      m.position.set(sx * (BOX_W / 2 + 0.05), 3.5, sz * (BOX_L / 2 + 0.05))
      m.renderOrder = 7
      posts.add(m)
    }
  scene.add(posts)
  // The bobbing arrow: white, with a dark outline (a back-face shell), side views only.
  const arrow = new T.Group()
  {
    const cone = new T.ConeGeometry(1.0, 1.7, 4)
    const shell = new T.Mesh(cone, new T.MeshBasicMaterial({ color: 0x1b2838, side: T.BackSide }))
    shell.scale.set(1.18, 1.14, 1.18)
    arrow.add(shell, new T.Mesh(cone, new T.MeshStandardMaterial({ color: 0xffffff, emissive: 0x777777, roughness: 0.4 })))
  }
  scene.add(arrow)
  // The dark footprint straight under the load, and the white "where it settles" marker under the trolley.
  const footprint = new T.Mesh(
    new T.PlaneGeometry(BOX_W, BOX_L),
    new T.MeshBasicMaterial({ color: 0x1b2838, transparent: true, opacity: 0.35, depthWrite: false }),
  )
  footprint.rotation.x = -Math.PI / 2
  footprint.renderOrder = 5
  scene.add(footprint)
  const settle = new T.Mesh(
    new T.RingGeometry(0.35, 0.62, 4),
    new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthWrite: false, side: T.DoubleSide }),
  )
  settle.rotation.set(-Math.PI / 2, 0, Math.PI / 4)
  settle.renderOrder = 6
  scene.add(settle)
  // The dashed travel line across the quay at travel height while carrying (side views only).
  const travelLine = new T.Line(
    new T.BufferGeometry().setFromPoints([new T.Vector3(TRUCK_X - 6, 0, BOX_L / 2 + 0.2), new T.Vector3(HULL_X1 + 2, 0, BOX_L / 2 + 0.2)]),
    new T.LineDashedMaterial({ color: 0xffffff, dashSize: 0.8, gapSize: 0.6 }),
  )
  travelLine.computeLineDistances()
  scene.add(travelLine)
  let guideClock = 0

  const crane = buildCrane()
  scene.add(crane.group)
  let loadShown: string | null = null
  const syncLoad = (kind: BoxKind | null, size: 20 | 40 = 40) => {
    if (kind === null || `${kind}:${size}` === loadShown) return
    loadShown = `${kind}:${size}`
    crane.load.clear()
    const m = makeBox(...LOOK[kind])
    if (size === 20) m.scale.z = BOX_L_20 / BOX_L
    crane.load.add(m)
  }
  syncLoad(loadKind)
  let craneZ = 0

  // The truck in the lane under the crane: tractor, skeletal chassis and the box it brings (prototype `buildTruck`).
  const truck = new T.Group()
  {
    const mT = M(0xd9482b, { roughness: 0.5 })
    const mD = M(0x23272d)
    const mG = M(0x203448, { roughness: 0.2, metalness: 0.2 })
    const mWt = M(0xe9ecef)
    box(truck, mT, -1.25, 1.25, 0.9, 3.7, -10.4, -7.3)
    box(truck, mG, -1.18, 1.18, 2.5, 3.4, -10.46, -9.9, false)
    box(truck, mWt, -1.27, 1.27, 3.7, 3.95, -10.2, -7.6)
    box(truck, mD, -1.1, -0.7, 0.95, CHASSIS_TOP, -7.3, 6.2)
    box(truck, mD, 0.7, 1.1, 0.95, CHASSIS_TOP, -7.3, 6.2)
    for (const z of [-6, -3, 0, 3, 6]) box(truck, mD, -1.2, 1.2, 1, 1.3, z - 0.15, z + 0.15)
    for (const z of [-9.4, -6.6, 3.8, 5.2]) for (const sx of [-1, 1]) box(truck, mD, sx > 0 ? 0.7 : -1.3, sx > 0 ? 1.3 : -0.7, 0, 1, z - 0.5, z + 0.5)
  }
  const truckCargo = new T.Group()
  truckCargo.position.y = CHASSIS_TOP + BOX_H / 2
  truck.add(truckCargo)
  truck.position.x = TRUCK_X
  scene.add(truck)
  let truckBoxShown: string | null = null
  const syncTruck = (tr: ShiftState['truck']) => {
    truck.visible = tr.phase === 'arrive' || tr.phase === 'parked' || tr.phase === 'leave'
    truck.position.z = tr.z
    const kind = tr.box?.kind ?? null
    const shown = kind && `${kind}:${tr.box?.size ?? 40}`
    if (shown === truckBoxShown) return
    truckBoxShown = shown
    truckCargo.clear()
    if (kind) {
      const m = makeBox(...LOOK[kind])
      if (tr.box?.size === 20) m.scale.z = BOX_L_20 / BOX_L
      truckCargo.add(m)
    }
  }
  const boxTop = new T.Vector3()

  // Two perspective cameras: the primary (full screen, or the split's side view) and the split's cab view.
  const cam = new T.PerspectiveCamera(15, 1, 1, 900)
  const cabCam = new T.PerspectiveCamera(33, 1, 1, 600)
  let nearFaded = false
  const fadeNear = (on: boolean) => {
    if (nearFaded === on) return
    nearFaded = on
    for (const m of crane.near) {
      m.transparent = on
      m.opacity = on ? 0.16 : 1
      m.depthWrite = !on
      m.needsUpdate = true
    }
  }
  const setCabHidden = (on: boolean) => {
    for (const m of crane.cab) m.visible = !on
  }
  const applyAim = (c: T.PerspectiveCamera, a: CameraAim, aspect: number) => {
    c.fov = a.fov
    c.aspect = aspect
    c.far = a.far
    c.up.set(...a.up)
    c.position.set(...a.position)
    c.lookAt(...a.target)
    c.updateProjectionMatrix()
    const fog = scene.fog as T.Fog
    fog.near = a.fogNear
    fog.far = a.fogFar
    fadeNear(a.fadeNear)
  }

  // Quality tiers: shadows rendered once per frame for both views; on a slow device shadows go, then the cab view
  // renders at reduced resolution into a target that is drawn into its viewport.
  renderer.shadowMap.autoUpdate = false
  const quality = createQualityGovernor()
  let tierShown = 0
  let cabTarget: T.WebGLRenderTarget | null = null
  const blitScene = new T.Scene()
  const blitCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const blitMat = new T.MeshBasicMaterial({ depthTest: false, depthWrite: false })
  blitScene.add(new T.Mesh(new T.PlaneGeometry(2, 2), blitMat))

  let split = 0.62
  let cabZoom = 0
  let cabX: number | null = null
  let fx: number | null = null
  let lastMode: ViewMode | null = null
  let blend: { p: T.Vector3; q: T.Quaternion; fov: number; t: number } | null = null

  return {
    frame(state, target, dt, mode = DEFAULT_VIEW_MODE, guides) {
      const w = canvas.clientWidth
      const h = canvas.clientHeight
      if (!w || !h) return null
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const pw = Math.round(w * dpr)
      const ph = Math.round(h * dpr)
      if (canvas.width !== pw || canvas.height !== ph) renderer.setSize(pw, ph, false)
      if (state.load) carried = state.load.kind
      syncBay(state.bay, state.twenties)
      syncLoad(state.load?.kind ?? null, state.load?.size ?? 40)
      syncTruck(state.truck)
      crane.load.visible = !!state.load
      poseCrane(crane, state.trolleyX, state.loadX, state.headblockY)
      // LL12: the spreader telescopes (end beams slide, side beams stretch); with a 20 ft box the whole crane
      // gantries a few metres along the quay to its end of the bay, easing there and back.
      const half = spreaderHalfLength(state.spreader, TELESCOPE_TIME)
      crane.tele.ends.forEach((e, i) => (e.position.z = (i === 0 ? 1 : -1) * (SPREADER_HALF_40 - half)))
      for (const s of crane.tele.sides) s.scale.z = half / SPREADER_HALF_40
      const wantZ = state.load?.size === 20 && target?.z !== undefined ? target.z : 0
      craneZ += (wantZ - craneZ) * Math.min(1, Math.max(0, dt) * 2.5)
      crane.group.position.z = craneZ
      const tilt = state.rest && !state.rest.seated && state.rest.kind !== 'ground' ? Math.max(-1, Math.min(1, state.rest.offset)) * 0.07 : 0
      crane.hoist.rotation.z = -tilt
      const lit = state.twistlock ? 'turn' : state.load ? 'locked' : 'off'
      crane.lights.color.setHex(lit === 'locked' ? 0x2bd67b : lit === 'turn' ? 0xffb000 : 0x3a3f46)
      crane.lights.emissive.setHex(lit === 'locked' ? 0x14c060 : lit === 'turn' ? 0xff8a00 : 0x000000)
      const tx = target ? target.x : null
      const surface = target ? target.surface : null
      guideClock += Math.max(0, dt)
      const g = guides ?? { settle: null, travelY: null, nudge: null, edge: false }
      ghost.visible = !!target && !!state.load
      pick.visible = !!target && !state.load
      if (target) {
        ghost.position.set(target.x, target.surface + BOX_H / 2 + 0.03, target.z ?? 0)
        ghost.scale.z = target.z !== undefined ? BOX_L_20 / BOX_L : 1
        pick.position.set(target.x, target.surface - BOX_H / 2, 0)
        // LL12: a 20 ft box on the truck gets a 20 ft pick frame; the posts stand at the 20 ft cell's corners.
        pick.scale.z = !state.load && target.row === null && state.truck.box?.size === 20 ? BOX_L_20 / BOX_L : 1
        const base = target.surface + (state.load ? BOX_H : 0)
        posts.position.set(target.x, base, state.load ? (target.z ?? 0) : 0)
        const postHalf = (state.load && target.z !== undefined ? BOX_L_20 : BOX_L) / 2 + 0.05
        for (const p of posts.children) p.position.z = Math.sign(p.position.z) * postHalf
        arrow.position.set(target.x, base + 3.4 + Math.sin(guideClock * 3) * 0.45, 0)
        arrow.rotation.set(Math.PI, guideClock * 1.4, 0)
      }
      const loadEnd = state.load?.size === 20 && target?.z !== undefined ? (target.z > 0 ? 'aft' : 'fore') : null
      const under = surfaceBelow(state, state.loadX, loadEnd)
      footprint.visible = state.bottomY - under > 0.25
      footprint.position.set(state.loadX, under + 0.06, craneZ)
      footprint.scale.y = state.load?.size === 20 ? BOX_L_20 / BOX_L : 1
      settle.visible = !!g.settle
      if (g.settle) settle.position.set(g.settle.x, g.settle.y + 0.09, craneZ)
      if (g.travelY !== null) travelLine.position.y = g.travelY

      // Quality tier.
      const tier = quality.sample(dt)
      if (tier !== tierShown) {
        tierShown = tier
        sun.castShadow = QUALITY_TIERS[tier]!.shadows
      }
      const cabScale = QUALITY_TIERS[tier]!.cabScale

      // Layout: the adaptive split, the cab zoom and centre, the side focus.
      const dx = tx === null ? null : state.loadX - tx
      const landscape = w >= h
      split = easeToward(split, splitRatioTarget(dx, landscape), 0.05, dt)
      const layout = layoutViews(mode, w, h, split)
      const zoomWant = dx === null || surface === null ? 0 : cabZoomTarget(dx, state.bottomY - surface)
      cabZoom = easeToward(cabZoom, zoomWant, 0.06, dt)
      const cWant = cabCentreX(state.trolleyX, state.loadX)
      cabX = cabX === null ? cWant : easeToward(cabX, cWant, 0.12, dt)
      const primary = layout.passes[0]!.camera
      const wantF = focusX(primary, state.loadX, tx)
      fx = fx === null ? wantF : easeToward(fx, wantF, 0.06, dt)
      if (lastMode !== null && mode !== lastMode && mode !== 'split') {
        blend = { p: cam.position.clone(), q: cam.quaternion.clone(), fov: cam.fov, t: 0 }
      } else if (mode === 'split') blend = null
      lastMode = mode

      renderer.shadowMap.needsUpdate = true
      renderer.setScissorTest(layout.passes.length > 1)
      for (const pass of layout.passes) {
        const r = pass.rect
        const isCab = pass.camera === 'cab'
        const c = isCab && mode === 'split' ? cabCam : cam
        const aim = isCab
          ? aimCamera('cab', r.w / r.h, cabX, null, cabZoom)
          : aimCamera(pass.camera, r.w / r.h, fx, focusY(pass.camera, state.bottomY, surface), 0)
        applyAim(c, aim, r.w / r.h)
        if (blend && c === cam) {
          blend.t = Math.min(1, blend.t + Math.max(0, dt) / BLEND_S)
          const e = easeInOut(blend.t)
          const tp = cam.position.clone()
          const tq = cam.quaternion.clone()
          const tf = cam.fov
          cam.position.lerpVectors(blend.p, tp, e)
          cam.quaternion.copy(blend.q).slerp(tq, e)
          cam.fov = blend.fov + (tf - blend.fov) * e
          cam.updateProjectionMatrix()
          if (blend.t >= 1) blend = null
        }
        setCabHidden(isCab)
        posts.visible = arrow.visible = !!target && !isCab
        travelLine.visible = g.travelY !== null && !isCab
        const vx = Math.round(r.x * dpr)
        const vy = Math.round((h - r.y - r.h) * dpr)
        const vw = Math.round(r.w * dpr)
        const vh = Math.round(r.h * dpr)
        if (isCab && cabScale < 1) {
          const tw = Math.max(1, Math.round(vw * cabScale))
          const th = Math.max(1, Math.round(vh * cabScale))
          if (!cabTarget) {
            cabTarget = new T.WebGLRenderTarget(tw, th, { depthBuffer: true })
            blitMat.map = cabTarget.texture
            blitMat.needsUpdate = true
          } else if (cabTarget.width !== tw || cabTarget.height !== th) cabTarget.setSize(tw, th)
          renderer.setRenderTarget(cabTarget)
          renderer.render(scene, c)
          renderer.setRenderTarget(null)
          renderer.setViewport(vx, vy, vw, vh)
          renderer.setScissor(vx, vy, vw, vh)
          renderer.render(blitScene, blitCam)
        } else {
          renderer.setViewport(vx, vy, vw, vh)
          renderer.setScissor(vx, vy, vw, vh)
          renderer.render(scene, c)
        }
        // Shadows once per frame: the second pass reuses the shadow map the first one drew.
        renderer.shadowMap.needsUpdate = false
      }
      setCabHidden(false)
      renderer.setScissorTest(false)
      renderer.setViewport(0, 0, pw, ph)
      let boxAt: SceneLayout['boxAt'] = null
      if (state.load) {
        const r = layout.passes[0]!.rect
        const c = layout.passes[0]!.camera === 'cab' && mode === 'split' ? cabCam : cam
        boxTop.set(state.loadX, state.bottomY + BOX_H + 0.4, 0).project(c)
        boxAt = { x: r.x + ((boxTop.x + 1) / 2) * r.w, y: r.y + ((1 - boxTop.y) / 2) * r.h }
      }
      // Nudge arrows beside the box in every pass; the edge pointer when the target is off the primary pass.
      const nudgeAt: SceneLayout['nudgeAt'] = []
      if (g.nudge) {
        for (const pass of layout.passes) {
          const isCab = pass.camera === 'cab'
          const c = isCab && mode === 'split' ? cabCam : cam
          const side = g.nudge === 'left' ? -1 : 1
          boxTop.set(state.loadX + side * (BOX_W / 2 + 1.2), state.bottomY + (state.load ? BOX_H / 2 : 0.4), 0).project(c)
          const r = pass.rect
          nudgeAt.push({ x: r.x + ((boxTop.x + 1) / 2) * r.w, y: r.y + ((1 - boxTop.y) / 2) * r.h, cab: isCab })
        }
      }
      let edgeAt: SceneLayout['edgeAt'] = null
      if (g.edge && target) {
        const r = layout.passes[0]!.rect
        const c = layout.passes[0]!.camera === 'cab' && mode === 'split' ? cabCam : cam
        boxTop.set(target.x, target.surface + (state.load ? BOX_H / 2 : -BOX_H / 2), 0).project(c)
        const p = edgePointer(((boxTop.x + 1) / 2) * r.w, ((1 - boxTop.y) / 2) * r.h, boxTop.z > 1, r.w, r.h)
        if (p) edgeAt = { x: r.x + p.x, y: r.y + p.y, angle: p.angle }
      }
      return { ...layout, boxAt, nudgeAt, edgeAt }
    },
    qualityTier: () => quality.tier(),
    dispose() {
      cabTarget?.dispose()
      // Box materials can be cached but no longer drawn (a cleared load or bay), so they are passed in as well.
      disposeObjects([scene, blitScene], [...mats.values(), postMat, blitMat])
      renderer.dispose()
    },
  }
}
