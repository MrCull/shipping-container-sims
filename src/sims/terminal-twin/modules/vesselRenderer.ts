/**
 * Vessel hulls in the twin (TT-27). Each vessel gets a procedural placeholder
 * hull at once, then its class's GLB (LOD0 / LOD1 / LOD2 chosen by camera
 * distance to the hull's bounds, with hysteresis) in its line's livery, plus
 * runtime name boards (bow flanks and transom) drawn on a canvas.
 *
 * Frames: the vessel root sits at (stern x, 0, anchorage z offset) like the
 * SceneModel's slot centres; the hull asset is placed in it by `hullPlacement`
 * from its sidecar, so the hull's bay grid lands on the engine's slots.
 * Nothing here is reactive (never put these objects in Vue state).
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { VesselSizeClass } from '../scenario/types'
import { BAY_PITCH_M, FENDER_GAP_M, ROW_PITCH_M, slotX, slotZ, TIER_PITCH_M } from '../scenario/vesselClasses'
import { vesselLine } from '../scenario/vesselNames'
import { liveryMaterial } from './containerAssets'
import { vesselMiddle, type SceneModel, type Vec3 } from './sceneModel'
import { hullMeta, loadHullModel, VESSEL_LIVERY_ATLAS, vesselHullColour, vesselLiveryIndex, type HullModel } from './vesselAssets'
import { HULL_COAMING_M, holdLinerOutline, holdLinerSpanAt, hullHatchOpenings, hullWithOpenHatches, openHatchBays } from './hullHatchOpening'
import { hatchEnabled } from '../engine'
import { hullPlacement, type HullMeta } from './vesselHull'
import { paintHull } from './hullPaint'
import { gangwayGeometry } from './gangway'
import { mooringLines, ropeGeometry } from './mooringLines'
import { boxUnit } from './boxHash'
import { buildRobMesh, type RobMesh } from './robBoxes'
import type { ColourBy, ColourContext, RobDisplay } from './colourBy'

/** After everything that can lie in a hold (hero markings are at 1), before the sea (2, `sceneRenderer.ts`). */
const SEA_LID_ORDER = 1.5

/** LOD switch distances (m, camera to the hull's bounding box) and hysteresis factor. */
export const DEFAULT_VESSEL_LOD = { lod1M: 300, lod2M: 1100, hysteresis: 1.1 }

/** What the twin draws for one vessel (dev API `sceneState().vesselHulls`). */
export interface VesselHullState {
  sizeClass: VesselSizeClass
  /** Operator from the scenario (`vesselLine`), null = generic livery. */
  line: string | null
  /** Vessel livery atlas tile (assets/models/vessels/vessel-livery-atlas.json). */
  liveryIndex: number
  /** Name drawn on the name boards. */
  name: string
  assets: 'placeholder' | 'loaded'
  /** LOD drawn (null while the placeholder shows or the vessel is not in the scene). */
  lod: 0 | 1 | 2 | null
  /** Triangles of the hull drawn at that LOD (null like `lod`). Below the sidecar's count wherever covers are cut (`openHatchBays`). */
  triangles: number | null
  /** Bays whose baked hatch covers are cut from this hull at every LOD (#173): every bay with hatch covers off; with them on, the bays with panels, which the twin draws (TT-R10). Empty = the hull is drawn as the GLB has it. */
  openHatchBays: number[]
  /** ROB boxes (spec #106) drawn in this vessel's hull: display-only remain-on-board boxes of its ROB bays. */
  robBoxes: number
  /** The ROB boxes are hidden (ROB display `hide`, #168). */
  robHidden: boolean
  /** The rendered hull's bay grid in world coordinates (from the GLB's bay_grid node); null when not in the scene. */
  bayGrid: {
    origin: Vec3
    holdTopY: number
    bayPitchM: number
    /** Aft edge of every bay (world x), bridge and funnel gaps included. */
    bayAftX: number[]
    rowPitchM: number
    tierPitchM: number
    holdTiers: number
    halfOffsetM: number
  } | null
}

interface VesselEntry {
  id: string
  sizeClass: VesselSizeClass
  line: string | null
  liveryIndex: number
  name: string
  meta: HullMeta
  root: THREE.Group
  placeholder: THREE.Group
  hull: THREE.Group | null
  levels: THREE.Object3D[]
  marker: THREE.Object3D | null
  lod: 0 | 1 | 2
  disposables: { dispose(): void }[]
  robBoxes: number
  rob: RobMesh | null
  /** Lines to the quay, built when the vessel first lies alongside (`berthX` they were built for). */
  lines: THREE.Mesh | null
  linesAt: number | null
  lineCount: number
  /** Vertices of one line in that mesh. */
  lineVertices: number
  /** Vertices of the lines and the plain gangway: from the middle distance on, its close-up parts behind these are left out. */
  plainVertices: number
}

export class VesselHulls {
  readonly group = new THREE.Group()
  private entries: VesselEntry[] = []
  private shared: { dispose(): void }[] = []
  private disposed = false
  private readonly box = new THREE.Box3()
  private readonly eye = new THREE.Vector3()
  /** Per vessel, the bays whose hatch panels the twin draws itself (TT-R10). */
  private readonly panelBays = new Map<string, Set<number>>()
  /** Per vessel, the bays whose baked covers are cut from the hull at every LOD (#173, `openHatchBays`). */
  private readonly openBays = new Map<string, Set<number>>()

  constructor(private model: SceneModel) {
    this.group.name = 'vessels'
    for (const id of model.hatchPanelIds) {
      const panel = model.hatchPanelSpec(id)
      if (!panel) continue
      let bays = this.panelBays.get(panel.vesselId)
      if (!bays) this.panelBays.set(panel.vesselId, (bays = new Set()))
      bays.add(panel.bay)
    }
    const hatchCovers = hatchEnabled(model.config)
    for (const v of model.config.vessels) {
      this.openBays.set(v.id, openHatchBays(hatchCovers, model.vesselSpec(v.id).bays, this.panelBays.get(v.id) ?? new Set()))
      const line = vesselLine(v) ?? null
      const liveryIndex = vesselLiveryIndex(line)
      const entry: VesselEntry = {
        id: v.id,
        sizeClass: v.sizeClass,
        line,
        liveryIndex,
        name: v.name,
        meta: hullMeta(v.sizeClass),
        root: new THREE.Group(),
        placeholder: this.placeholder(v.id, vesselHullColour(liveryIndex)),
        hull: null,
        levels: [],
        marker: null,
        lod: 0,
        disposables: [],
        robBoxes: 0,
        rob: null,
        lines: null,
        linesAt: null,
        lineCount: 0,
        lineVertices: 0,
        plainVertices: 0,
      }
      const rob = buildRobMesh(this.model.vesselSpec(v.id), model.robBoxesOf(v.id))
      if (rob) {
        entry.root.add(rob.mesh)
        entry.robBoxes = rob.count
        entry.rob = rob
        entry.disposables.push(rob)
      }
      entry.root.name = v.id
      entry.root.visible = false
      entry.root.add(entry.placeholder)
      this.group.add(entry.root)
      this.entries.push(entry)
    }
    for (const sizeClass of new Set(this.entries.map((e) => e.sizeClass))) {
      loadHullModel(sizeClass).then(
        (hull) => {
          if (this.disposed) return
          for (const e of this.entries) if (e.sizeClass === sizeClass) this.attachHull(e, hull)
        },
        (err: unknown) => console.warn(`Terminal Twin: ${sizeClass} hull GLB failed to load; keeping the placeholder`, err),
      )
    }
  }

  private track<T extends { dispose(): void }>(thing: T): T {
    this.shared.push(thing)
    return thing
  }

  /**
   * Procedural low-poly hull (phase 1, shown until the GLB loads): a plan-view
   * outline extruded from the keel to the main deck, hatch covers per bay, the
   * accommodation block and a funnel. Local frame: stern at x = 0, quay-side
   * hull face at z = -FENDER_GAP_M.
   */
  private placeholder(id: string, hullColour: string): THREE.Group {
    const spec = this.model.vesselSpec(id)
    const group = new THREE.Group()
    group.name = 'placeholder'
    const draft = 10
    const mainDeck = spec.deckHeightM - 0.8
    const bow = Math.min(30, spec.loaM * 0.12)
    const outline = new THREE.Shape()
    outline.moveTo(0, 0)
    outline.lineTo(spec.loaM - bow, 0)
    outline.lineTo(spec.loaM, spec.beamM / 2)
    outline.lineTo(spec.loaM - bow, spec.beamM)
    outline.lineTo(0, spec.beamM)
    outline.closePath()
    const hullGeo = this.track(new THREE.ExtrudeGeometry(outline, { depth: mainDeck + draft, bevelEnabled: false }))
    hullGeo.rotateX(-Math.PI / 2) // shape Y (beam) -> -Z (seaward), extrusion -> +Y
    const hull = new THREE.Mesh(hullGeo, this.track(new THREE.MeshStandardMaterial({ color: hullColour, roughness: 0.6 })))
    hull.position.set(0, -draft, -FENDER_GAP_M)
    hull.castShadow = true
    const white = this.track(new THREE.MeshStandardMaterial({ color: '#f1f3f5', roughness: 0.6 }))
    for (const s of spec.superstructures) {
      const height = spec.deckTiers * TIER_PITCH_M + 8
      const width = s.kind === 'bridge' ? spec.beamM - 2 : spec.beamM / 4
      const block = new THREE.Mesh(this.track(new THREE.BoxGeometry(s.toM - s.fromM, height, width)), white)
      block.position.set((s.fromM + s.toM) / 2, mainDeck + height / 2, -FENDER_GAP_M - spec.beamM / 2)
      group.add(block)
    }
    const hatchMat = this.track(new THREE.MeshStandardMaterial({ color: '#5b6470', roughness: 0.8 }))
    const hatchGeo = this.track(new THREE.BoxGeometry(BAY_PITCH_M - 1.2, 0.8, spec.rows * ROW_PITCH_M))
    for (let bay = 0; bay < spec.bays; bay++) {
      if (this.openBays.get(id)?.has(bay)) continue // cut open (#173), or drawn as panels (HatchPanels)
      const hatch = new THREE.Mesh(hatchGeo, hatchMat)
      hatch.position.set(slotX(spec, 0, bay), spec.deckHeightM - 0.4, slotZ(spec, (spec.rows - 1) / 2))
      group.add(hatch)
    }
    group.add(hull)
    return group
  }

  private attachHull(e: VesselEntry, model: HullModel): void {
    const material = liveryMaterial(model.material, VESSEL_LIVERY_ATLAS)
    material.userData.liveryBase.value = e.liveryIndex
    if (material.map) material.map.anisotropy = 8
    paintHull(material, VESSEL_LIVERY_ATLAS, model.meta.bayGrid.holdTopY - HULL_COAMING_M, boxUnit(e.id, 'hull-wear'))
    e.disposables.push(material)
    const hull = new THREE.Group()
    hull.name = 'hull'
    const p = hullPlacement(model.meta, 0)
    hull.position.set(p.x, p.y, p.z)
    const boards = this.nameBoards(e, model.meta)
    const open = this.openBays.get(e.id) ?? new Set<number>()
    e.levels = model.lods.map((lodGeometry, i) => {
      let geometry = lodGeometry
      if (open.size > 0) {
        // this copy of the hull has no baked covers over the open bays (#173, and the panels the twin draws, TT-R10), and a hole in the deck
        const attributes = Object.fromEntries(
          Object.entries(lodGeometry.attributes).map(([name, a]) => [name, { array: a.array as ArrayLike<number>, itemSize: a.itemSize }]),
        )
        const index = lodGeometry.getIndex()
        const cut = hullWithOpenHatches(model.meta, i as 0 | 1 | 2, { index: index ? (index.array as ArrayLike<number>) : null, attributes }, open)
        geometry = new THREE.BufferGeometry()
        for (const [name, array] of Object.entries(cut)) geometry.setAttribute(name, new THREE.BufferAttribute(array, lodGeometry.attributes[name].itemSize))
        geometry.computeBoundingBox()
        geometry.computeBoundingSphere()
        e.disposables.push(geometry)
      }
      const level = new THREE.Group()
      level.name = `LOD${i}`
      const mesh = new THREE.Mesh(geometry, material)
      mesh.castShadow = true
      mesh.receiveShadow = true
      level.add(mesh)
      if (boards && i < 2) level.add(i === 0 ? boards : boards.clone())
      level.visible = i === 0
      hull.add(level)
      return level
    })
    const marker = new THREE.Object3D()
    marker.name = 'bay_grid'
    marker.position.copy(model.bayGrid)
    hull.add(marker)
    if (open.size > 0) {
      hull.add(this.holdLiners(model.meta, open))
      const lid = this.seaLid(model.meta, open)
      if (lid) hull.add(lid)
    }
    e.marker = marker
    e.hull = hull
    e.lod = 0
    e.root.remove(e.placeholder)
    e.root.add(hull)
  }

  /** Dark pits inside the coamings of the bays whose deck is open (TT-R10): the hold seen through a lifted panel, narrowing towards the keel (hull profile, #131). One mesh, inside faces only. */
  private holdLiners(meta: HullMeta, bays: ReadonlySet<number>): THREE.Mesh {
    // a little inside the coaming so the walls do not fight with it
    // the section is the hull profile (#131): a stepped V, lower hold tiers narrower than the upper ones
    const boxes = hullHatchOpenings(meta, bays).map((o) => {
      const shape = new THREE.Shape(holdLinerOutline(meta, o).map(([z, y]) => new THREE.Vector2(z, y)))
      const depth = o.x1 - o.x0 - 0.04
      // shape x = world z, shape y = world y, extruded along local z; rotate that onto +x
      return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(o.x1 - 0.02, 0, 0)
    })
    const geometry = this.track(mergeGeometries(boxes) as THREE.BufferGeometry)
    for (const b of boxes) b.dispose()
    const liner = new THREE.Mesh(geometry, this.track(new THREE.MeshStandardMaterial({ color: '#272d35', roughness: 0.9, side: THREE.BackSide })))
    liner.name = 'hold_liners'
    liner.receiveShadow = true
    return liner
  }

  /**
   * Keeps the sea out of the holds that reach below the waterline: the sea is one plane that runs through the hulls. An invisible
   * sheet just above the water in each open pit, drawn after what lies in the pit and before the sea, takes its place in the depth buffer.
   */
  private seaLid(meta: HullMeta, bays: ReadonlySet<number>): THREE.Mesh | null {
    const y = meta.waterline.y + 0.05
    const sheets = hullHatchOpenings(meta, bays).flatMap((o) => {
      const span = holdLinerSpanAt(holdLinerOutline(meta, o), y)
      return span ? [new THREE.PlaneGeometry(o.x1 - o.x0 - 0.04, span[1] - span[0]).rotateX(-Math.PI / 2).translate((o.x0 + o.x1) / 2, y, (span[0] + span[1]) / 2)] : []
    })
    if (sheets.length === 0) return null
    const geometry = this.track(mergeGeometries(sheets) as THREE.BufferGeometry)
    for (const s of sheets) s.dispose()
    const lid = new THREE.Mesh(geometry, this.track(new THREE.MeshBasicMaterial({ colorWrite: false })))
    lid.name = 'sea_lid'
    lid.renderOrder = SEA_LID_ORDER
    return lid
  }

  /** Name boards from the sidecar's `nameboard_*` attach points: the vessel name in capitals, white or dark by hull colour. */
  private nameBoards(e: VesselEntry, meta: HullMeta): THREE.Mesh | null {
    const boards = meta.attachPoints.filter((a) => a.name.startsWith('nameboard_') && a.normal && a.heightM && a.widthM)
    if (!boards.length || typeof document === 'undefined') return null
    const text = e.name.toUpperCase()
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    const font = 'bold 96px Archivo, "Arial Narrow", Arial, sans-serif'
    ctx.font = font
    const textW = Math.ceil(ctx.measureText(text).width) + 24
    canvas.width = Math.min(4096, textW)
    canvas.height = 128
    ctx.font = font
    ctx.fillStyle = new THREE.Color(vesselHullColour(e.liveryIndex)).getHSL({ h: 0, s: 0, l: 0 }).l > 0.6 ? '#1b2633' : '#f4f5f6'
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'center'
    ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 4, canvas.width - 24)
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = 4
    const aspect = canvas.width / canvas.height
    const positions: number[] = []
    const uvs: number[] = []
    const up = new THREE.Vector3(0, 1, 0)
    for (const b of boards) {
      const n = new THREE.Vector3(...b.normal!)
      const right = n.clone().negate().cross(up).normalize()
      let h = b.heightM! * (128 / 96)
      let w = h * aspect
      if (w > b.widthM!) {
        h *= b.widthM! / w
        w = b.widthM!
      }
      if (b.surface) {
        this.boardOnPlating(b.surface, n.z > 0, w / b.widthM!, h / b.heightM!, positions, uvs)
        continue
      }
      const c = new THREE.Vector3(...b.position).addScaledVector(n, 0.02)
      const corner = (sx: number, sy: number) => c.clone().addScaledVector(right, (sx * w) / 2).addScaledVector(up, (sy * h) / 2)
      const [a, bb, cc, d] = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)]
      for (const v of [a, bb, cc, a, cc, d]) positions.push(v.x, v.y, v.z)
      uvs.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1)
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    geometry.computeVertexNormals()
    const material = new THREE.MeshStandardMaterial({ map: texture, alphaTest: 0.4, roughness: 0.6 })
    e.disposables.push(texture, geometry, material)
    const mesh = new THREE.Mesh(geometry, material)
    mesh.name = 'name_boards'
    return mesh
  }

  /** A name laid on the flared bow plating: a strip between the sidecar's two edges. `across` and `up` are the shares of the board the text fills. */
  private boardOnPlating(surface: { bottom: [number, number, number][]; top: [number, number, number][] }, quaySide: boolean, across: number, up: number, positions: number[], uvs: number[]): void {
    const n = surface.bottom.length - 1
    const at = (s: number, v: number): [number, number, number] => {
      const x = Math.min(n - 1e-6, Math.max(0, (0.5 + (s - 0.5) * across) * n))
      const i = Math.floor(x)
      const f = x - i
      const r = 0.5 + (v - 0.5) * up
      return [0, 1, 2].map((c) => {
        const low = surface.bottom[i][c] * (1 - f) + surface.bottom[i + 1][c] * f
        const high = surface.top[i][c] * (1 - f) + surface.top[i + 1][c] * f
        return low * (1 - r) + high * r
      }) as [number, number, number]
    }
    for (let i = 0; i < n; i++) {
      const [s0, s1] = [i / n, (i + 1) / n]
      // the quay side reads aft to fore, the sea side fore to aft
      const [u0, u1] = quaySide ? [s0, s1] : [1 - s0, 1 - s1]
      const corners: [[number, number, number], number, number][] = [[at(s0, 0), u0, 0], [at(s1, 0), u1, 0], [at(s1, 1), u1, 1], [at(s0, 1), u0, 1]]
      for (const k of quaySide ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) {
        positions.push(...corners[k][0])
        uvs.push(corners[k][1], corners[k][2])
      }
    }
  }

  /** Shows the made-fast `share` of a ship's mooring lines while she lies alongside, and her gangway with the last of them; one mesh per vessel, rebuilt only if she berths elsewhere. */
  private updateLines(e: VesselEntry, alongsideX: number | null, share: number): void {
    if (alongsideX !== null && e.linesAt !== alongsideX) {
      e.lines?.removeFromParent()
      e.lines?.geometry.dispose()
      const lines = mooringLines(e.meta, alongsideX, this.model.config.quay.lengthM)
      const ropes = ropeGeometry(lines)
      const gangway = gangwayGeometry(e.meta) // behind the lines in the same mesh: no draw call of its own
      const geometry = new THREE.BufferGeometry()
      geometry.setAttribute('position', new THREE.Float32BufferAttribute([...ropes.position, ...gangway.position], 3))
      geometry.setAttribute('normal', new THREE.Float32BufferAttribute([...ropes.normal, ...gangway.normal], 3))
      const vertices = ropes.position.length / 3
      const colour = new Float32Array(ropes.position.length + gangway.position.length)
      const rope = new THREE.Color('#cfc6ad')
      for (let i = 0; i < vertices; i++) rope.toArray(colour, i * 3)
      colour.set(gangway.colour, ropes.position.length)
      geometry.setAttribute('color', new THREE.BufferAttribute(colour, 3))
      e.lineVertices = vertices / Math.max(1, lines.length)
      e.plainVertices = vertices + gangway.plainVertices
      this.ropeMaterial ??= this.track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }))
      e.lines = new THREE.Mesh(geometry, this.ropeMaterial)
      e.lines.name = 'mooring_lines'
      e.linesAt = alongsideX
      e.lineCount = lines.length
      e.root.add(e.lines)
    }
    if (!e.lines) return
    // every line has the same number of vertices, so drawing the first so many draws whole lines
    const drawn = Math.round(share * e.lineCount)
    e.lines.visible = alongsideX !== null && drawn > 0 && e.lod < 2
    // the gangway goes down once she is all fast
    e.lines.geometry.setDrawRange(0, drawn < e.lineCount ? e.lineVertices * drawn : e.lod === 0 ? Infinity : e.plainVertices)
  }

  private ropeMaterial: THREE.MeshStandardMaterial | null = null

  update(t: number, cameraPosition: THREE.Vector3): void {
    const { lod1M, lod2M, hysteresis } = DEFAULT_VESSEL_LOD
    for (const e of this.entries) {
      const p = this.model.vesselPlacement(e.id, t)
      e.root.visible = p !== null
      if (!p) continue
      const { loaM, beamM, draftM, airDraftM } = e.meta.dimensions
      // turned about the middle of the hull; the camera is taken into the unturned hull's frame, so its box stays upright
      const middle = vesselMiddle(p, { loaM, beamM })
      const [c, s] = [Math.cos(p.yaw), Math.sin(p.yaw)]
      e.root.rotation.y = p.yaw
      const [dx, dz] = [p.x - middle.x, p.zOffset - middle.z]
      e.root.position.set(middle.x + dx * c + dz * s, 0, middle.z - dx * s + dz * c)
      if (!e.hull) continue
      const [cx, cz] = [cameraPosition.x - middle.x, cameraPosition.z - middle.z]
      this.eye.set(middle.x + cx * c - cz * s, cameraPosition.y, middle.z + cx * s + cz * c)
      const q = e.meta.waterline.quayLevelAboveWaterlineM
      this.box.min.set(p.x, -q - draftM, p.zOffset - FENDER_GAP_M - beamM)
      this.box.max.set(p.x + loaM, airDraftM - q, p.zOffset - FENDER_GAP_M)
      const d = this.box.distanceToPoint(this.eye)
      // Hysteresis: a boundary moves away from the current level, so a level is kept until the distance clearly crosses it.
      const b01 = e.lod >= 1 ? lod1M / hysteresis : lod1M * hysteresis
      const b12 = e.lod >= 2 ? lod2M / hysteresis : lod2M * hysteresis
      const next: 0 | 1 | 2 = d > b12 ? 2 : d > b01 ? 1 : 0
      if (next !== e.lod) {
        e.levels[e.lod].visible = false
        e.levels[next].visible = true
        e.lod = next
      }
      this.updateLines(e, p.zOffset === 0 ? p.x : null, p.lines)
    }
  }

  stats(): { visible: number; assets: 'placeholder' | 'loaded'; lods: { lod0: number; lod1: number; lod2: number } } {
    const lods = { lod0: 0, lod1: 0, lod2: 0 }
    let visible = 0
    for (const e of this.entries) {
      if (!e.root.visible) continue
      visible++
      if (e.hull) lods[(['lod0', 'lod1', 'lod2'] as const)[e.lod]]++
    }
    return { visible, assets: this.entries.every((e) => e.hull) ? 'loaded' : 'placeholder', lods }
  }

  private colourKey = ''

  /** Colour by (#130) and ROB display (#168): repaints the ROB boxes when the mode or the display changes; `hide` never draws them (`robBoxes` reads 0). */
  setColour(mode: ColourBy, robDisplay: RobDisplay, ctx: ColourContext): void {
    const key = `${mode}:${robDisplay}`
    if (key === this.colourKey) return
    this.colourKey = key
    for (const e of this.entries) {
      if (!e.rob) continue
      e.rob.setColour(mode, robDisplay, ctx)
      e.rob.mesh.visible = robDisplay !== 'hide'
    }
  }

  states(): Record<string, VesselHullState> {
    const out: Record<string, VesselHullState> = {}
    for (const e of this.entries) {
      let bayGrid: VesselHullState['bayGrid'] = null
      if (e.root.visible && e.marker && e.hull) {
        e.root.updateMatrixWorld(true)
        const o = e.marker.getWorldPosition(new THREE.Vector3())
        const g = e.meta.bayGrid
        bayGrid = {
          origin: { x: o.x, y: o.y, z: o.z },
          holdTopY: o.y + (g.holdTopY - g.origin[1]),
          bayPitchM: g.bayPitchM,
          bayAftX: g.bayAftX.map((x) => o.x + (x - g.origin[0])),
          rowPitchM: g.rowPitchM,
          tierPitchM: g.tierPitchM,
          holdTiers: g.holdTiers,
          halfOffsetM: g.halfOffsetM,
        }
      }
      out[e.id] = {
        sizeClass: e.sizeClass,
        line: e.line,
        liveryIndex: e.liveryIndex,
        name: e.name,
        assets: e.hull ? 'loaded' : 'placeholder',
        lod: e.hull && e.root.visible ? e.lod : null,
        triangles: e.hull && e.root.visible ? this.triangles(e) : null,
        openHatchBays: [...(this.openBays.get(e.id) ?? [])].sort((a, b) => a - b),
        robBoxes: e.rob && !e.rob.mesh.visible ? 0 : e.robBoxes,
        robHidden: e.rob ? !e.rob.mesh.visible : false,
        bayGrid,
      }
    }
    return out
  }

  private triangles(e: VesselEntry): number {
    let n = 0
    e.levels[e.lod].traverse((o) => {
      const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined
      if (g && o.name === '' && (o as THREE.Mesh).isMesh) n += (g.index ? g.index.count : g.getAttribute('position').count) / 3
    })
    return n
  }

  dispose(): void {
    this.disposed = true
    for (const d of this.shared) d.dispose()
    for (const e of this.entries) {
      for (const d of e.disposables) d.dispose()
      e.lines?.geometry.dispose()
    }
    this.shared = []
  }
}
