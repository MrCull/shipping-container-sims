/**
 * The hero level (#258): within about 15 m of the camera, the faces of boxes the camera can see are drawn from the
 * hero face models (true corrugation, door furniture, physically based paint) over the plain box and the close-up
 * markings, which stay the fallback for every face without hero detail. `ContainerCloseups` forwards its offers here.
 *
 * Selection is `heroFaceSelection.ts` (exposed, facing, nearest first, capped by the quality level, with hysteresis).
 * Drawing is instanced per (size, face kind, part): a part is one InstancedMesh of every chosen face of that kind,
 * so draw calls are bounded by the kinds in use, not by faces. The paint is white and takes the box's colour (livery
 * body or colour-by tint) from the instance colour; wear (rust, scuffs) is driven in the shader from the box's wear
 * seed (`wearFor`), so a box looks the same at every zoom and after a rewind. Models load on the first face that needs
 * them; until a model has arrived its faces simply show the close-up level.
 *
 * Markings (#260): a face's box number, plates and wear are painted at about four times the close-up resolution into the
 * hero atlas (`heroMarkings.ts`) as part of the face's preparation, drawn as a transparent decal over the hero paint, and the
 * close-up decal under a fully faded-in hero face is not drawn (`covers`). `setMarkStep('standard')` falls back to today's
 * marking resolution without losing the hero geometry; faces repaint through the same preparation queue.
 *
 * Arrival is smooth (#259, `heroPrep.ts`): a chosen face is drawn only once it is prepared (model built, paint and wear
 * set up), preparation runs nearest first within a per-frame allowance and only while the camera is calm, a prepared
 * face fades in (screen-door dither over the close-up level, so no sorting and no pop), and a prepared face that stays
 * chosen keeps its detail through a camera move.
 */
import * as THREE from 'three'
import type { ContainerSize } from '../scenario/types'
import type { FaceCandidate } from './closeupFaceBudget'
import type { CloseupSource } from './containerCloseups'
import type { ExposedFaces } from './exposedFaces'
import { patchContactShadow } from './contactShadow'
import { FACE_CODE, paintBox, withBoxSize } from './boxPaint'
import { loadHeroFace, type HeroFaceLoader, type HeroPart } from './heroAssets'
import { canvasHeroMarkBackend } from './containerTextures'
import { heroDepthBias, HeroMarkings, markKindOf, type HeroMarkBackend, type HeroMarkStep } from './heroMarkings'
import { CameraGate, fadeAlpha, HERO_STILL_SETTLE_MS, HERO_STILL_SPEED_MPS, runPrep, type PrepItem } from './heroPrep'
import { facingCandidates, HERO_DISTANCE_M, HERO_HYSTERESIS, heroFaceOf, heroKindOf, selectHeroFaces, type HeroKind, type HeroLimits } from './heroFaceSelection'

/** Instances per mesh: the largest cap (High, 32 boxes x 3 faces) with headroom. */
export const HERO_CAPACITY = 128
const Y_AXIS = new THREE.Vector3(0, 1, 0)
/** Detail map repeats per world metre (the model's detail maps are authored for 0.5 m). */
const DETAIL_PER_M = 2
/** Share of the detail map's relief that is drawn: at full strength its 0.5 m repeat reads as hammered metal. */
const DETAIL_RELIEF = 0.25

interface Offer {
  key: number
  size: ContainerSize
  x: number
  y: number
  z: number
  yaw: number
  source: () => CloseupSource
  tint: number
}

interface Look {
  tint: number
  colour: THREE.Color
  /** Offset into the detail maps (m) and the box's code (`CloseupSource.code`). */
  wear: [number, number, number]
}

interface Part {
  mesh: THREE.InstancedMesh
  wear: THREE.InstancedBufferAttribute | null
  fade: THREE.InstancedBufferAttribute
  triangles: number
}

type Entry = { state: 'loading' } | { state: 'failed' } | { state: 'loaded'; raw: HeroPart[] } | { state: 'ready'; parts: Part[] }

/** Fade-in: a per-instance 0 to 1 opacity drawn as an ordered screen-door dither (discard), so there is no blending or sorting. */
const FADE_VERTEX_DECL = 'attribute float heroFade;\nvarying float vHeroFade;'
const FADE_FRAGMENT_DECL = 'varying float vHeroFade;'
const FADE_DISCARD = `if (vHeroFade < 0.999) {
  float heroDither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (heroDither >= vHeroFade) discard;
}`

/** Outward normal of a hero model in its own frame. */
const OUTWARD: Record<HeroKind, readonly [number, number, number]> = { side: [0, 0, 1], front: [-1, 0, 0], door: [1, 0, 0], roof: [0, 1, 0] }

/** Patches the paint for per-instance wear and the shared contact darkening (detail maps repeat in world metres). */
function patchPaint(material: THREE.MeshStandardMaterial, kind: HeroKind): void {
  material.normalScale.multiplyScalar(DETAIL_RELIEF)
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 heroWear;\n' + FADE_VERTEX_DECL)
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
vHeroFade = heroFade;
vec2 heroUv = vec2(position.x + position.z, position.y + 0.37 * (position.x - position.z)) * ${DETAIL_PER_M.toFixed(1)} + heroWear.xy;
#ifdef USE_NORMALMAP
  vNormalMapUv = heroUv;
#endif
#ifdef USE_ROUGHNESSMAP
  vRoughnessMapUv = heroUv;
#endif
#ifdef USE_METALNESSMAP
  vMetalnessMapUv = heroUv;
#endif`,
      )
      .replace('#include <project_vertex>', '#include <project_vertex>\n' + heroDepthBias(OUTWARD[kind]))
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FADE_FRAGMENT_DECL)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
${FADE_DISCARD}`,
      )
    patchContactShadow(shader)
  }
  material.customProgramCacheKey = () => `tt-hero-paint-${kind}`
  paintBox(material, 'hero')
}

function patchFixed(material: THREE.MeshStandardMaterial, kind: HeroKind): void {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\n' + FADE_VERTEX_DECL).replace('#include <uv_vertex>', '#include <uv_vertex>\nvHeroFade = heroFade;').replace('#include <project_vertex>', '#include <project_vertex>\n' + heroDepthBias(OUTWARD[kind]))
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\n' + FADE_FRAGMENT_DECL).replace('#include <color_fragment>', '#include <color_fragment>\n' + FADE_DISCARD)
    patchContactShadow(shader)
  }
  material.customProgramCacheKey = () => `tt-hero-fixed-${kind}`
}

export class HeroLevel {
  readonly group = new THREE.Group()
  private limits: HeroLimits = { boxes: 0, distanceM: HERO_DISTANCE_M, hysteresis: HERO_HYSTERESIS }
  private entries = new Map<string, Entry>()
  private previous = new Set<number>()
  private looks = new Map<number, Look>()
  private offers: Offer[] = []
  private offerOf = new Map<number, number>()
  /** Faces prepared (model built, look made), with the time they became ready: only these are drawn. */
  private readyAt = new Map<number, number>()
  /** Faces whose marking tile could not be had (every tile of the kind shown): not retried until they leave or the step changes. */
  private markFailed = new Set<number>()
  /** Faces drawn fully faded in with their markings (the close-up decal under them is not drawn). */
  private covered = new Set<number>()
  private readonly gate = new CameraGate()
  /** The still-camera floor's gate: stricter, the camera has stopped. */
  private readonly stillGate = new CameraGate(HERO_STILL_SPEED_MPS, HERO_STILL_SETTLE_MS)
  private pending = 0
  private fading = false
  private preparedTotal = 0
  private candidates: FaceCandidate[] = []
  private cam = new THREE.Vector3()
  private open = false
  private faceCount = 0
  private boxCount = 0
  private readonly q = new THREE.Quaternion()
  private readonly turn = new THREE.Quaternion().setFromAxisAngle(Y_AXIS, Math.PI)
  private readonly m = new THREE.Matrix4()
  private readonly p = new THREE.Vector3()
  private readonly one = new THREE.Vector3(1, 1, 1)
  /** Model requests made (none before the first close zoom). */
  requests = 0
  /** Called when a model arrives, so the host redraws a still frame with the new faces. */
  onReady: (() => void) | null = null

  constructor(
    private readonly loader: HeroFaceLoader = loadHeroFace,
    /** Milliseconds clock for the camera gate, the allowance and the fade (a test passes a fake one). */
    private readonly now: () => number = () => performance.now(),
    markBackend: HeroMarkBackend = canvasHeroMarkBackend(),
  ) {
    this.group.name = 'containers-hero'
    this.marks = new HeroMarkings(markBackend)
    this.group.add(this.marks.group)
  }

  /** The hero marking atlas (#260). */
  readonly marks: HeroMarkings

  /** Switches the marking resolution (`sharp`, about 4x the close-up level, or `standard`, today's); false when unchanged. */
  setMarkStep(step: HeroMarkStep): boolean {
    const changed = this.marks.setStep(step)
    if (changed) {
      this.markFailed.clear()
      this.onReady?.() // redraw a still frame: the tiles repaint through preparation
    }
    return changed
  }

  get markStep(): HeroMarkStep {
    return this.marks.step
  }

  /** True when the close-up decal of face `id` is hidden under a fully faded-in hero face with its markings (as of the last frame). */
  covers(id: number): boolean {
    return this.covered.has(id)
  }

  setLimits(next: Partial<HeroLimits>): void {
    const before = this.cap
    const floorBefore = this.floorMode
    Object.assign(this.limits, next)
    // a still camera does not redraw by itself: a changed cap (Auto's ladder, #261) must reach the screen on the next frame
    if (this.cap !== before || this.floorMode !== floorBefore) this.onReady?.()
  }

  /** Boxes' worth of faces drawn at most: the quality cap, or the still-camera floor when that is higher. */
  private get cap(): number {
    return Math.max(this.limits.boxes, this.limits.stillBoxes ?? 0)
  }

  /** True when the cap in force is the still-camera floor: faces are prepared only once the camera has stopped. */
  private get floorMode(): boolean {
    return (this.limits.stillBoxes ?? 0) > this.limits.boxes
  }

  begin(camera: THREE.Vector3): void {
    this.cam.copy(camera)
    const now = this.now()
    const calm = this.gate.update(camera.x, camera.y, camera.z, now)
    const still = this.stillGate.update(camera.x, camera.y, camera.z, now)
    this.open = this.floorMode ? still : calm
    this.offers.length = 0
    this.offerOf.clear()
    this.candidates.length = 0
  }

  /** Offers box `key` with its exposed faces (the same call the close-up level gets). */
  offer(key: number, size: ContainerSize, x: number, y: number, z: number, yaw: number, faces: ExposedFaces, source: () => CloseupSource, tint = -1): void {
    if (this.cap <= 0) return
    const before = this.candidates.length
    facingCandidates(key, { size, x, y, z, yaw }, faces, this.cam, this.candidates)
    if (this.candidates.length === before) return
    const idx = this.offers.length
    this.offers.push({ key, size, x, y, z, yaw, source, tint })
    for (let i = before; i < this.candidates.length; i++) this.offerOf.set(this.candidates[i].id, idx)
  }

  end(): void {
    this.covered.clear()
    this.marks.beginFrame()
    this.marks.setBoxes(this.cap)
    for (const e of this.entries.values()) if (e.state === 'ready') for (const part of e.parts) part.mesh.count = 0
    this.faceCount = 0
    this.boxCount = 0
    this.pending = 0
    this.fading = false
    if (this.cap <= 0) {
      this.previous.clear()
      this.looks.clear()
      this.readyAt.clear()
      this.markFailed.clear()
      this.marks.endFrame()
      return
    }
    const boxes = Math.min(this.cap, Math.floor(HERO_CAPACITY / 3))
    const chosen = selectHeroFaces(this.candidates, { ...this.limits, boxes }, this.previous)
    this.previous = new Set(chosen)
    for (const id of this.looks.keys()) if (!this.previous.has(id)) this.looks.delete(id)
    for (const id of this.readyAt.keys()) if (!this.previous.has(id)) this.readyAt.delete(id)
    for (const id of this.markFailed) if (!this.previous.has(id)) this.markFailed.delete(id)
    for (const id of chosen) this.marks.touch(id) // shown this frame: not to be reused by a new tile below
    this.prepare(chosen)
    const now = this.now()
    const drawnBoxes = new Set<number>()
    const written = new Map<Part, number>()
    for (const id of chosen) {
      const oi = this.offerOf.get(id)
      if (oi === undefined) continue
      const o = this.offers[oi]
      const info = heroKindOf(heroFaceOf(id).face)
      if (!info) continue
      const readyAt = this.readyAt.get(id)
      if (readyAt === undefined) continue // not prepared yet: the close-up level shows
      // no marking tile to be had: the close-up face keeps showing instead (its decal would be hidden behind the depth-biased hero paint)
      if (this.markFailed.has(id)) continue
      const entry = this.entry(o.size, info.kind)
      if (entry.state !== 'ready') continue
      const look = this.lookOf(id, o)
      const alpha = fadeAlpha(readyAt, now)
      if (alpha < 1) this.fading = true
      const face = heroFaceOf(id).face
      const marked = this.marks.has(id)
      if (marked) this.marks.place(id, face, o.size, o.x, o.y, o.z, o.yaw, alpha)
      if (alpha >= 1 && (marked || !markKindOf(face))) this.covered.add(id)
      drawnBoxes.add(o.key)
      this.faceCount++
      // the box's pose; the -Z side is the side model turned 180 degrees about the vertical
      this.q.setFromAxisAngle(Y_AXIS, o.yaw)
      if (info.turn) this.q.multiply(this.turn)
      this.m.compose(this.p.set(o.x, o.y, o.z), this.q, this.one)
      for (const part of entry.parts) {
        const n = written.get(part) ?? 0
        written.set(part, n + 1)
        part.mesh.setMatrixAt(n, this.m)
        part.fade.setX(n, alpha)
        if (part.wear) {
          part.mesh.setColorAt(n, look.colour)
          part.wear.setXYZW(n, look.wear[0], look.wear[1], look.wear[2], info.turn ? -FACE_CODE[info.kind] : FACE_CODE[info.kind])
        }
      }
    }
    for (const [part, n] of written) {
      part.mesh.count = n
      part.mesh.instanceMatrix.needsUpdate = true
      part.fade.needsUpdate = true
      if (part.wear && part.mesh.instanceColor) {
        part.mesh.instanceColor.needsUpdate = true
        part.wear.needsUpdate = true
      }
    }
    this.marks.endFrame()
    this.boxCount = drawnBoxes.size
  }

  /**
   * Prepares chosen faces that are not ready: models that have arrived get built, the face's look is made. Nearest first,
   * within the per-frame allowance, and only while the camera is calm. Faces already ready are never touched here.
   */
  private prepare(chosen: readonly number[]): void {
    const d2 = new Map<number, number>()
    for (const c of this.candidates) d2.set(c.id, c.d2)
    const items: PrepItem[] = []
    for (const id of chosen) {
      const oi = this.offerOf.get(id)
      const { face } = heroFaceOf(id)
      const info = heroKindOf(face)
      if (oi === undefined || !info) continue
      const o = this.offers[oi]
      const wantsMarks = markKindOf(face) !== null && !this.marks.has(id) && !this.markFailed.has(id)
      if (this.readyAt.has(id) && !wantsMarks) continue
      const entry = this.entry(o.size, info.kind)
      if (entry.state !== 'loaded' && entry.state !== 'ready') continue
      items.push({
        d2: d2.get(id) ?? 0,
        run: () => {
          if (!this.readyAt.has(id)) {
            this.build(o.size, info.kind)
            this.lookOf(id, o)
            this.readyAt.set(id, this.now())
            this.preparedTotal++
          }
          // the face's markings, painted inside the same allowance; a face with no tile to give shows without them
          if (wantsMarks && !this.marks.paint(id, face, o.size, o.source())) this.markFailed.add(id)
        },
      })
    }
    if (!this.open) {
      this.pending = items.length
      return
    }
    const ran = runPrep(items, this.now)
    this.pending = items.length - ran
  }

  private lookOf(id: number, o: Offer): Look {
    const have = this.looks.get(id)
    if (have && have.tint === o.tint) return have
    const src = o.source()
    const seed = src.markings.wear.seed
    const look: Look = {
      tint: o.tint,
      colour: new THREE.Color(src.bodyColour),
      // a per-box offset into the detail maps (metres), from the wear seed; the weathering itself is the shared one (`boxPaint.ts`)
      wear: [((seed & 0xffff) / 0xffff) * 31, (((seed >>> 16) & 0xffff) / 0xffff) * 31, src.code ?? 0],
    }
    this.looks.set(id, look)
    return look
  }

  private entry(size: ContainerSize, kind: HeroKind): Entry {
    const k = `${size}-${kind}`
    const have = this.entries.get(k)
    if (have) return have
    const loading: Entry = { state: 'loading' }
    this.entries.set(k, loading)
    this.requests++
    this.loader(size, kind).then(
      (parts) => {
        this.entries.set(k, { state: 'loaded', raw: parts })
        this.onReady?.()
      },
      (err: unknown) => {
        console.warn(`Terminal Twin: hero face ${k} failed to load; keeping the close-up level`, err)
        this.entries.set(k, { state: 'failed' })
      },
    )
    return loading
  }

  /** Turns a loaded model into its instanced meshes (once; part of a face's preparation, so inside the allowance). */
  private build(size: ContainerSize, kind: HeroKind): void {
    const k = `${size}-${kind}`
    const e = this.entries.get(k)
    if (e?.state === 'loaded') this.entries.set(k, { state: 'ready', parts: e.raw.map((p) => this.buildPart(k, p, size, kind)) })
  }

  private buildPart(name: string, part: HeroPart, size: ContainerSize, kind: HeroKind): Part {
    const material = part.material.clone()
    material.polygonOffset = true
    material.polygonOffsetFactor = -1
    material.polygonOffsetUnits = -1
    if (part.tinted) patchPaint(material, kind)
    else patchFixed(material, kind)
    let wear: THREE.InstancedBufferAttribute | null = null
    if (part.tinted) {
      wear = new THREE.InstancedBufferAttribute(new Float32Array(HERO_CAPACITY * 4), 4)
      wear.setUsage(THREE.DynamicDrawUsage)
      part.geometry.setAttribute('heroWear', wear)
      withBoxSize(part.geometry, size)
    }
    const fade = new THREE.InstancedBufferAttribute(new Float32Array(HERO_CAPACITY).fill(1), 1)
    fade.setUsage(THREE.DynamicDrawUsage)
    part.geometry.setAttribute('heroFade', fade)
    const mesh = new THREE.InstancedMesh(part.geometry, material, HERO_CAPACITY)
    mesh.name = `containers-hero-${name}${part.tinted ? '-paint' : ''}`
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    if (part.tinted) mesh.setColorAt(0, new THREE.Color('#ffffff')) // the colour exists from the first frame: no recompile
    mesh.count = 0
    mesh.frustumCulled = false
    mesh.castShadow = false
    mesh.receiveShadow = true
    this.group.add(mesh)
    return { mesh, wear, fade, triangles: part.triangles }
  }

  /** Hero faces drawn in the last frame (never above `boxes x 3`). */
  get faces(): number {
    return this.faceCount
  }

  /** Faces prepared since the start (cumulative; none while the camera moves fast). */
  get prepared(): number {
    return this.preparedTotal
  }

  /** True while faces wait for preparation or are fading in: the host keeps redrawing a still camera. */
  get busy(): boolean {
    return this.pending > 0 || this.fading
  }

  /** True when nothing more is coming for this view: no model is loading and no face waits or fades (screenshots wait on this). */
  get settled(): boolean {
    if (this.busy) return false
    for (const e of this.entries.values()) if (e.state === 'loading') return false
    return true
  }

  /** Boxes with at least one hero face drawn in the last frame. */
  get count(): number {
    return this.boxCount
  }

  cost(): { drawCalls: number; triangles: number } {
    let drawCalls = 0
    let triangles = 0
    for (const e of this.entries.values()) {
      if (e.state !== 'ready') continue
      for (const part of e.parts) {
        if (part.mesh.count === 0) continue
        drawCalls++
        triangles += part.triangles * part.mesh.count
      }
    }
    return { drawCalls, triangles }
  }

  dispose(): void {
    for (const e of this.entries.values()) {
      if (e.state !== 'ready') continue
      for (const part of e.parts) {
        this.group.remove(part.mesh)
        part.mesh.geometry.dispose()
        ;(part.mesh.material as THREE.Material).dispose()
        part.mesh.dispose()
      }
    }
    this.entries.clear()
    this.marks.dispose()
  }
}
