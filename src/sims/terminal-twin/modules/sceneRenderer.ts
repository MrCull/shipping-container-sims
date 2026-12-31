/**
 * Phase 1 procedural low-poly scene: quay, water, STS cranes on their rail,
 * yard blocks (rails, bay marks, WTP pads, transfer stalls) and ASCs. Vessel hulls are drawn by VesselHulls (placeholder, then the TT-27 GLB LODs in the line's livery,
 * see vesselRenderer.ts). Containers are drawn by the ContainerInstancer: procedural
 * placeholder boxes at once, then the phase 2 GLB LODs (LOD0 near the camera,
 * LOD1 elsewhere) with a per-instance livery as soon as they load. STS cranes
 * start as procedural placeholders and switch to the phase 2 Malaccamax GLB
 * (`StsModel`, three LODs, rigged) once it loads. Shared
 * geometries and materials; nothing here is reactive (never put these in Vue state).
 *
 * `update(model, t)` poses everything for display time `t` from the
 * SceneModel timelines.
 */
import * as THREE from 'three'
import { ascIndexOf, ascSpanM, BAY_PITCH_M as YARD_BAY_PITCH_M, bayZ, stacksEndZ, ROW_PITCH_M as YARD_ROW_PITCH_M, rowX, transferStallLayout, STALL_LENGTH_M } from '../engine'
import type { ScenarioConfig } from '../scenario/types'
import { CONTAINER_DIMS, type SceneModel, type Vec3 } from './sceneModel'
import { STS } from './equipmentDims'
import { entityBounds } from './picking'
import type { VesselLabelState } from './vesselCountdownLabels'
import { OverlayLayers, type LabelScreen, type OverlayLayerStats } from './overlayLayers'
import { NO_OVERLAYS, type OverlayState } from './overlays'

export type { OverlayState }
import { ContainerCloseups, type CloseupSource } from './containerCloseups'
import { loadHeroEquipment } from './heroEquipmentAssets'
import { inLivery, machineLiveryOf } from './machineLivery'
import { HeroEquipmentLevel, heroPieceAliases, type HeroPiece, type HeroPieceAliases, type HeroPieceInfo } from './heroEquipment'
import { HeroLevel } from './heroRenderer'
import type { HeroMarkStep } from './heroMarkings'
import { ContainerInstancer, type DrawnBox } from './containerInstancer'
import { describeMarkings, type MarkingsInput } from './containerMarkings'
import { colourContextOf, colourOf, DEFAULT_COLOUR_BY, DEFAULT_ROB_DISPLAY, hexToInt, isTimeBased, type ColourBy, type ColourContext, type RobDisplay } from './colourBy'
import { liveryBodyColour, loadContainerAssets, type ContainerAssets } from './containerAssets'
import { ReeferUnits } from './reeferUnits'
import { buildReeferRacks } from './reeferRacks'
import { boxTone, liveryIndexForBox, WHITE_TILE, toneFraction, tonedColour, type BoxTone } from './boxLivery'
import { QUAY_ABOVE_WATER_M } from '../scenario/vesselClasses'
import { beaconFlashOn, GantryBeacons } from './gantryBeacons'
import type { SoundSource } from './soundMixer'
import { GullCalls, ShotTracker } from './soundShots'
import { TRACTOR_BAY_PAVED_M, type LandsideStats } from './landsideRenderer'
import { EQUIPMENT_KINDS, type EquipmentKindDef, type KindFrame, type KindRenderer, type KindRendererHost } from './equipmentKinds'
import { GROUND_ROTATION_X, StaticBatch } from './staticBatch'
import { QUALITY_PROFILES, type QualityProfile } from './quality'
import { AtmosphereRig, type AtmosphereState } from './atmosphereRig'
import { StackMap, setStackShade, useStackMap } from './stackShade'
import { setContactShadows } from './contactShadow'
import type { Lighting } from './atmosphere'
import { withGroundDetail } from './groundDetail'
import { buildGroundWear } from './groundWear'
import { handoverGround, railGround, type GroundPiece } from './handoverGround'
import { groundSiteOf, STORED_BOX_TINT, type GroundStore } from './groundStore'
import { buildLandsideLot, lotLayout } from './landsideLot'
import type { GroundBounds } from './sunShadow'
import { createWaterMaterial } from './water'
import { VesselWakes } from './vesselWake'
import { wayOutOf } from './infrastructureLayout'
import { trackEnds } from './railThroat'
import { backdropModelAssets, buildBackdrop, GENERIC_SCENERY, type Backdrop, type BackdropKind } from './backdrop'
import type { TerminalScenery } from '../terminals/sceneryTypes'
import { InfrastructureScene, type InfrastructureStats } from './infrastructureRenderer'
import { loadInfrastructureAssets } from './infrastructureAssets'
import { defaultNumberFormat } from '../i18n/format'

export interface SceneStats extends HeroPieceAliases {
  /** Container instances drawn. */
  containers: number
  /** Scenery boxes and trailers on the terminal's spare ground (`groundStore.ts`); `containerLods` counts these boxes too. */
  groundStore: { boxes: number; trailers: number }
  /** Trucks drawn and queued at the gate (TT-13). */
  landside: LandsideStats
  /** Phase 2 infrastructure (TT-28): instanced gate, quay, yard and building models. */
  infrastructure: InfrastructureStats
  /** Hatch panels drawn (TT-R10): on their hatch, on a spreader or in the laydown. */
  hatchPanels: number
  /** Gantry beacons (#125): machines gantrying (their beacons flash) and those whose lamps are lit this instant. */
  gantryBeacons: { gantrying: string[]; lit: string[] }
  /** STS crane objects in the scene. */
  sts: number
  /** SHC objects in the scene. */
  shcs: number
  /** ASC objects in the scene (one or two per yard block). */
  ascs: number
  /** Vessel hulls currently visible. */
  vessels: number
  /** 'placeholder' until every scenario vessel's hull GLB has loaded (TT-27). */
  vesselAssets: 'placeholder' | 'loaded'
  /** Visible vessels per hull LOD (placeholders not counted). */
  vesselLods: { lod0: number; lod1: number; lod2: number }
  /** Ships whose bow wave, wake or berthing wash is on the water (`modules/vesselWake.ts`). */
  wakes: string[]
  /** Floating status labels shown over vessels that are not yet working (#126), with their text and countdown. */
  vesselLabels: VesselLabelState[]
  overlays: OverlayState
  /** Reserved zones highlighted (0 when the reservations overlay is off). */
  reservedZones: number
  /** Rail segments highlighted (0 when the ASC rail overlay is off). */
  reservedRailSegments: number
  /** Occupancy and label overlay counts (zeros while those overlays are off). */
  layers: OverlayLayerStats
  /** Container instances per LOD (placeholders count as LOD1). */
  containerLods: { lod0: number; lod1: number; closeup: number; closeupFaces: number; heroFaces: number; heroPrepared: number; heroDrawCalls: number; heroTriangles: number; heroMarkStep: HeroMarkStep; heroMarkPages: number; heroMarkTiles: number; heroMarkDrawCalls: number; heroMarkBytes: number; culled: number }
  /** Hero pieces in the scene: spreaders (#273, at most the quality level's `heroEquipment`) plus SHC bodies (#275, at most `heroShc`) plus trucks (#276, at most `heroTrucks`). */
  heroEquipment: number
  /** Each hero piece per piece type (`HERO_PIECES`) with its world bounds and those of the rig meshes it replaces. */
  heroPieces: Record<HeroPiece, HeroPieceInfo[]>
  /** SHC objects per LOD (all 0 until the SHC GLB has loaded). */
  shcLods: { lod0: number; lod1: number; lod2: number }
  /** 'placeholder' until the SHC GLB has loaded. */
  shcAssets: 'placeholder' | 'loaded'
  /** ASC objects per LOD (all 0 until the ASC GLB has loaded). */
  ascLods: { lod0: number; lod1: number; lod2: number }
  /** 'placeholder' until the ASC GLB has loaded. */
  ascAssets: 'placeholder' | 'loaded'
  /** 'placeholder' until the container GLBs have loaded. */
  containerAssets: 'placeholder' | 'loaded'
  /** 'placeholder' (procedural cranes) until the STS GLB has loaded. */
  stsAssets: 'placeholder' | 'loaded'
  /** STS cranes per LOD drawn (placeholders count as none). */
  stsLods: { lod0: number; lod1: number; lod2: number }
}

/** What the scene draws for one container (dev API). */
export interface RenderedLivery {
  /** Livery atlas index (see assets/models/containers/livery-atlas.json). */
  index: number
  size: string
  lod: 0 | 1
  /** Colour-by tint (0xRRGGBB) drawn, -1 for the livery. */
  tint: number
  /** Centre drawn at the last update (m, world). */
  centre: Vec3
}

const LAND_RAIL_Z = STS.waterRailZ + STS.gauge

/** Time-based colour modes (dwell, planned departure, transit) are re-evaluated per box once per this many sim seconds... */
const COLOUR_BUCKET_S = 30
/** ...and at most this many boxes per frame, so a flat-out clock never spends a frame on colours (the rest catch up over the next frames). */
const COLOUR_BUDGET_PER_FRAME = 4000

/** Posing cull (#257): a box carried or driven is never faster than this (m/s; trucks run 8, cranes less), so a box out of view is posed again only once it could have travelled into it. */
const MAX_BOX_SPEED_MS = 20
/** Extra reach (m) around a moving box's cached position before it may be skipped: a spreader hangs a few metres above its box, and the box must be posed whenever its spreader is in view. */
const POSE_CULL_SLACK_M = 20

/** The scene's ambience (gulls, water, wind): not a machine, the same level everywhere. */
const HARBOUR_SOURCE: SoundSource = { id: 'harbour', machine: 'harbour', x: 0, y: 0, z: 0, motion: 'idle' }

export class SceneRenderer {
  readonly scene = new THREE.Scene()
  private containers: ContainerInstancer
  /** The hero level (#258): drawn over the close-up level; its cap comes from the quality profile. */
  private readonly hero = new HeroLevel()
  /** The hero equipment level (#273): hero spreaders on the nearest rigs; its cap comes from the quality profile. Close-up carriers wear the terminal's livery, as the models under them do. */
  private readonly heroEquipment = new HeroEquipmentLevel({
    load: async (kind) => {
      const hero = await loadHeroEquipment(kind)
      return kind === 'shc-body' ? inLivery(hero, 'shc', machineLiveryOf(this.model.config)) : hero
    },
  })
  private containerLivery: number[]
  /** Per-box tone shift in the default colour mode (#361), a pure function of the id. */
  private containerTone: BoxTone[]
  /** Colour by (#130): the mode, the facts its legend needs, and per box the tint drawn (0xRRGGBB, -1 = livery) with the epoch and time bucket it was computed for. */
  private colourBy: ColourBy = DEFAULT_COLOUR_BY
  // What the container posing has covered (#250).
  private posedT: number | null = null
  private posedSeq = 0
  private posedCount = 0
  private posedEpoch = -1
  /** The 30 s colour bucket of the last full pass, and whether that pass left boxes on a stale tint (over the per-frame budget): either makes the next pass full in a time-based mode. */
  private posedBucket = -1
  private colourPending = false
  private readonly moving = new Set<number>()
  /** Sim time each moving box was last posed at (#257). */
  private readonly posedAt: number[] = []
  private readonly vesselBoxes = new Map<string, Set<number>>()
  private readonly boxVessel: (string | undefined)[] = []
  private readonly vesselSig = new Map<string, string>()
  private robDisplay: RobDisplay = DEFAULT_ROB_DISPLAY
  /** Numbers drawn in the scene (the vessel labels' moves) in the UI locale; set by the scene driver each frame. */
  formatNumber: (n: number) => string = defaultNumberFormat
  private colourCtx: ColourContext
  private colourEpoch = 1
  private tint: number[] = []
  private tintEpoch: number[] = []
  private tintBucket: number[] = []
  private disposed = false
  private lastT = 0
  private renderers: { def: EquipmentKindDef; renderer: KindRenderer }[] = []
  private beacons: GantryBeacons
  private sounds: SoundSource[] = []
  // Reuse the incremental box pose pass. A stack of reefers should sound like one fan bed.
  private readonly yardReefers = new Map<number, SoundSource>()
  private readonly reeferUnits = new ReeferUnits()
  private shots = new ShotTracker()
  private gulls = new GullCalls()
  /** True while the sim clock runs: cranes only gantry (alarm, beacons) when time moves. */
  live = false
  private laneOverlay: THREE.Group
  private zoneMeshes = new Map<string, THREE.Mesh>()
  private overlays: OverlayState = { ...NO_OVERLAYS }
  private reservedZones = 0
  private layers: OverlayLayers
  private railMeshes = new Map<string, THREE.Mesh>()
  private railMaterials: THREE.MeshBasicMaterial[] = []
  private reservedRailSegments = 0
  private readonly matrix = new THREE.Matrix4()
  private selection: THREE.LineSegments
  private disposables: { dispose(): void }[] = []
  /** Every water plane (the sea, a terminal's channel) wears this one material (`modules/water.ts`). */
  private water: THREE.ShaderMaterial
  /** What ships under way do to it (`modules/vesselWake.ts`). */
  private readonly wakes: VesselWakes
  /** Ground whose shadows are drawn: the terminal, its aprons and the water beside the ships. */
  private readonly shadowGround: GroundBounds
  private quality: QualityProfile = QUALITY_PROFILES.high
  private atmosphere: AtmosphereRig
  private readonly stackMap: StackMap | null
  private backdrop: Backdrop
  private readonly scenery: TerminalScenery
  /** Scenery boxes and trailers on spare ground. The boxes take the container instancer's first keys; the model's box `i` has key `storedBoxes + i`. */
  private readonly store: GroundStore | null
  private readonly storedBoxes: number
  /** The `colourEpoch` they were last painted for. */
  private storedEpoch = -1
  private infrastructure: InfrastructureScene
  /** Phase 1 procedural quay lines, ASC rails and ground markings: hidden once the phase 2 infrastructure draws. */
  private infraPlaceholders: THREE.Object3D[] = []

  /**
   * `scenery`: what stands round the terminal (`terminals/looks.ts`); absent = the generic coastline.
   * `closeups` and `useContainerAssets` let a headless host (the drawn-box reference test, the posing baseline) run the posing loop without a canvas or the GLBs.
   */
  constructor(
    private model: SceneModel,
    options: { closeups?: ContainerCloseups; scenery?: TerminalScenery } = {},
  ) {
    const { config } = model
    const scenery = (this.scenery = options.scenery ?? GENERIC_SCENERY)
    this.atmosphere = new AtmosphereRig(this.scene, model, scenery)
    this.water = this.track(createWaterMaterial(this.atmosphere.sky))
    this.wakes = new VesselWakes(
      model.vesselIds.map((id) => ({ id, hull: model.vesselSpec(id) })),
      (id, t) => model.vesselPlacement(id, t),
      this.atmosphere.sky,
    )
    this.scene.add(this.wakes.group)
    this.shadowGround = { minX: -600, maxX: config.quay.lengthM + 600, minZ: -120, maxZ: 900 }
    this.addGround(config)
    this.backdrop = buildBackdrop(scenery, config.quay.lengthM, this.water, this.atmosphere.sky.skyDaylight, wayOutOf(model.landside), model.rail?.gantries ? trackEnds(model.rail).x1 : null)
    this.scene.add(this.backdrop.group)
    this.addYard()
    const site = scenery.groundStore && groundSiteOf(model)
    this.store = (site && scenery.groundStore?.(site)) || null
    this.storedBoxes = this.store?.boxes.length ?? 0
    this.addWearAndLot()
    this.beacons = new GantryBeacons(this.scene, (thing) => this.track(thing))
    const host: KindRendererHost = { scene: this.scene, model, track: (thing) => this.track(thing), isDisposed: () => this.disposed, beacons: this.beacons }
    for (const def of EQUIPMENT_KINDS) this.renderers.push({ def, renderer: def.createRenderer(host) })
    this.infrastructure = new InfrastructureScene({ config, landside: model.landside, pads: model.pads, truckBays: !model.landCarriers, blocks: model.blockList })
    this.scene.add(this.infrastructure.group)
    const infraNames = [...new Set([...this.infrastructure.assetNames(), ...backdropModelAssets(scenery)])]
    loadInfrastructureAssets(infraNames).then(
      (assets) => {
        if (this.disposed) return
        this.infrastructure.setAssets(assets)
        this.backdrop.useModels(assets)
        for (const r of this.renderers) r.renderer.onInfrastructureLoaded?.()
        this.atmosphere.useMastModels()
        for (const o of this.infraPlaceholders) o.visible = false
      },
      (err: unknown) => console.warn('Terminal Twin: infrastructure GLBs failed to load; keeping procedural infrastructure', err),
    )
    this.laneOverlay = this.buildLaneOverlay()
    this.buildZoneMeshes()
    this.layers = new OverlayLayers(model)
    this.scene.add(this.layers.group)
    this.buildRailMeshes()

    const capacity: Partial<Record<string, number>> = {}
    for (const id of model.containerIds) capacity[model.containerSize[id]] = (capacity[model.containerSize[id]] ?? 0) + 1
    // boxes trucks bring are created during the run: room for them (instances beyond the capacity are not drawn)
    if (config.landside) {
      const perDay = (config.landside.hourlyProfile ?? []).reduce((a, b) => a + b, 0)
      const extra = Math.min(2500, Math.ceil(perDay * 0.5) + (config.landside.scripted?.length ?? 0) + 60)
      for (const size of ['20', '40', '40HC'] as const) capacity[size] = (capacity[size] ?? 0) + extra
    }
    // and those that come by train
    if (config.rail) for (const size of ['20', '40', '40HC'] as const) capacity[size] = (capacity[size] ?? 0) + config.rail.boxesIn * config.rail.timetable.length * (config.rail.days ?? 3)
    for (const { size } of this.store?.boxes ?? []) capacity[size] = (capacity[size] ?? 0) + 1
    this.containers = new ContainerInstancer(capacity, {}, options.closeups)
    this.containers.setHero(this.hero)
    this.stackMap = this.addStackMap()
    this.containers.setMarkingsSource((key) => {
      const stored = this.store?.boxes[key]
      if (stored) return this.closeupSource({ ...stored, laden: false }, stored.livery, boxTone(stored.id), this.colourBy === 'default' ? -1 : STORED_BOX_TINT)
      const i = key - this.storedBoxes
      const id = model.containerIds[i]
      const d = model.containerDetail[id]
      return this.closeupSource(
        { id, size: model.containerSize[id], line: model.containerLine[id], isoType: d?.isoType, laden: d?.laden ?? true, heavy: d?.heavy },
        this.containerLivery[i],
        this.containerTone[i] ?? boxTone(id),
        this.tint[i],
      )
    })
    // default-mode tile: the line's livery or a leasing variant, from the box id (#360); colour-by tints use the true line
    this.containerLivery = model.containerIds.map((id) => liveryIndexForBox(id, model.containerLine[id], model.isReefer(id)))
    this.containerTone = model.containerIds.map((id) => boxTone(id))
    this.colourCtx = colourContextOf(config)
    this.scene.add(this.containers.group, this.reeferUnits.group)
    const racks = buildReeferRacks(model.blockList, (x) => this.track(x))
    if (racks) this.scene.add(racks)
    loadContainerAssets().then(
      (assets) => {
        if (!this.disposed) this.useContainerAssets(assets)
      },
      (err: unknown) => console.warn('Terminal Twin: container GLBs failed to load; keeping placeholders', err),
    )

    const box = this.track(new THREE.BoxGeometry(1, 1, 1))
    const edges = this.track(new THREE.EdgesGeometry(box))
    this.selection = new THREE.LineSegments(edges, this.track(new THREE.LineBasicMaterial({ color: '#f59e0b' })))
    this.selection.visible = false
    this.scene.add(this.selection)
  }

  private track<T extends { dispose(): void }>(thing: T): T {
    this.disposables.push(thing)
    return thing
  }

  /** The yard's stack heights, for the shade between them (`stackShade.ts`). */
  private addStackMap(): StackMap | null {
    const blocks = this.model.blockList
    if (blocks.length === 0) return null
    const map = this.track(
      new StackMap({
        minX: Math.min(...blocks.map((b) => b.x - ascSpanM(b.rows) / 2)),
        maxX: Math.max(...blocks.map((b) => b.x + ascSpanM(b.rows) / 2)),
        minZ: Math.min(...blocks.map((b) => b.wtpZ)),
        maxZ: Math.max(...blocks.map((b) => stacksEndZ(b) + YARD_BAY_PITCH_M / 2)),
      }),
    )
    this.containers.setStackMap(map)
    return map
  }

  private addGround(config: ScenarioConfig): void {
    const length = config.quay.lengthM
    const water = new THREE.Mesh(this.track(new THREE.PlaneGeometry(40000, 12000)), this.water)
    water.rotation.x = -Math.PI / 2
    water.position.set(length / 2, -QUAY_ABOVE_WATER_M, -6000)
    water.receiveShadow = true
    water.renderOrder = 2 // the sea and the ground after what stands on them, so a hidden pixel of theirs is never shaded
    this.scene.add(water)

    const apronDepth = 900
    const northM = this.scenery.apronNorthM ?? 600
    const apron = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(length + 600 + northM, 3, apronDepth)),
      this.track(withGroundDetail(new THREE.MeshStandardMaterial({ color: '#9a9c9a', roughness: 0.95 }), 'concrete')),
    )
    apron.position.set((length + 600 - northM) / 2, -1.5, apronDepth / 2)
    apron.receiveShadow = true
    apron.renderOrder = 1
    this.scene.add(apron)

    const strip = (z: number, width: number, colour: string, y = 0.02, placeholder = false) => {
      const m = new THREE.Mesh(
        this.track(new THREE.PlaneGeometry(length + 80, width)),
        this.track(new THREE.MeshStandardMaterial({ color: colour, roughness: 0.9 })),
      )
      m.rotation.x = -Math.PI / 2
      m.position.set(length / 2, y, z)
      m.receiveShadow = true
      this.scene.add(m)
      if (placeholder) this.infraPlaceholders.push(m)
    }
    strip(0.6, 1.2, '#e5c84a', 0.02, true) // quay edge
    strip(STS.waterRailZ, 0.5, '#4b4f55', 0.04, true) // STS rails
    strip(LAND_RAIL_Z, 0.5, '#4b4f55', 0.04, true)
    const { stsGroundLaneZ0M: z0, stsGroundLaneSpacingM: dz } = config.layout
    const lanes = Math.max(0, ...config.sts.map((s) => s.groundPositions))
    for (let lane = 0; lane <= lanes; lane++) strip(z0 - dz / 2 + lane * dz, 0.15, '#eef0f2', 0.03)
  }

  /** Blocks: paved slab, ASC rails, bay marks and transfer stalls; WTP pad markings. */
  private addYard(): void {
    const { graph } = this.model
    const slab = this.track(withGroundDetail(new THREE.MeshStandardMaterial({ color: '#b4b6b3', roughness: 0.95 }), 'concrete'))
    const rail = this.track(new THREE.MeshStandardMaterial({ color: '#4b4f55', roughness: 0.8 }))
    const mark = this.track(new THREE.MeshBasicMaterial({ color: '#8d9091' }))
    const stall = this.track(new THREE.MeshStandardMaterial({ color: '#f2c94c', roughness: 0.8 }))
    // every flat piece below is merged per material (StaticBatch): ~1,300 meshes at TTI scale become a handful of draw calls
    const batch = new StaticBatch()
    const ph = new StaticBatch() // phase 1 rails and ground markings: hidden once the phase 2 infrastructure draws (TT-28)
    const flat = (w: number, d: number, x: number, y: number, z: number, mat: THREE.Material, receiveShadow = false, into: StaticBatch = batch) => {
      const geo = new THREE.PlaneGeometry(w, d)
      into.add(geo, mat, { x, y, z }, { rotationX: GROUND_ROTATION_X, receiveShadow })
      geo.dispose()
    }
    for (const b of this.model.blockList) {
      const z0 = b.lastPadZ + 7
      const endZ = stacksEndZ(b)
      const depth = endZ - z0 + 22
      const span = ascSpanM(b.rows)
      flat(span + 3.6, depth, b.x, 0.02, z0 + depth / 2, slab, true)
      for (const dx of [-span / 2, span / 2]) {
        const geo = new THREE.BoxGeometry(0.4, 0.2, depth)
        ph.add(geo, rail, { x: b.x + dx, y: 0.1, z: z0 + depth / 2 })
        geo.dispose()
      }
      // row lines (between the rows) and bay ticks along the block
      const lines = new THREE.BufferGeometry()
      const pts: number[] = []
      for (let r = 0; r <= b.rows; r++) {
        const x = rowX(b, r + 0.5)
        pts.push(x, 0.05, z0 + 1, x, 0.05, endZ + 3.35)
      }
      lines.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
      this.track(lines)
      this.scene.add(new THREE.LineSegments(lines, this.track(new THREE.LineBasicMaterial({ color: '#8d9091' }))))
      flat(b.rows * YARD_ROW_PITCH_M, 0.12, b.x, 0.04, bayZ(b, 1) - YARD_BAY_PITCH_M / 2, mark)
      for (let bay = 1; bay <= b.bays; bay++) flat(b.rows * YARD_ROW_PITCH_M, 0.12, b.x, 0.04, bayZ(b, bay) + YARD_BAY_PITCH_M / 2, mark)
      // transfer stalls (truck handover, TT-13) at the landside end
      for (const st of this.model.landCarriers ? [] : transferStallLayout(b)) {
        flat(3.2, STALL_LENGTH_M, st.x, 0.03, st.z, stall, false, ph)
      }
    }
    const padMat = this.track(new THREE.MeshStandardMaterial({ color: '#f2c94c', roughness: 0.8 }))
    const padInner = this.track(new THREE.MeshStandardMaterial({ color: '#8f918f', roughness: 0.95 }))
    for (const p of this.model.pads) {
      flat(3.2, 13, p.x, 0.03, p.z, padMat, false, ph)
      flat(2.8, 12.6, p.x, 0.035, p.z, padInner, false, ph)
    }
    this.addHandoverGround(flat)
    // SHC parking spots and queue areas (TT-R12): painted bays beside the pads, tinted by what waits there
    const bayMat = {
      parking: this.track(new THREE.MeshStandardMaterial({ color: '#9aa0a6', roughness: 0.9 })),
      sts: this.track(new THREE.MeshStandardMaterial({ color: '#3b82c4', roughness: 0.9 })),
      block: this.track(new THREE.MeshStandardMaterial({ color: '#e08a2c', roughness: 0.9 })),
    }
    // a bay lies along the spur an SHC drives in on: parking spots (#160) off the aisle along X, queue spots along Z
    const bay = (id: string, kind: keyof typeof bayMat) => {
      const n = graph.nodes[id]
      const alongX = graph.edges.some((e) => e.to === id && e.axis === 'x')
      const [w, l] = alongX ? [13.6, 3.6] : [3.6, 13.6]
      flat(w, l, n.x, 0.03, n.z, bayMat[kind])
      flat(w - 0.4, l - 0.4, n.x, 0.035, n.z, padInner)
    }
    for (const id of Object.values(graph.parkingNode)) bay(id, 'parking')
    for (const area of graph.queueAreas) for (const id of area.nodes) bay(id, area.kind)
    for (const m of batch.build((x) => this.track(x))) this.scene.add(m)
    for (const m of ph.build((x) => this.track(x))) {
      this.scene.add(m)
      this.infraPlaceholders.push(m)
    }
  }

  /** The road of the shuttle carriers that serve trucks, their parking and the edge of the truck places (#577). */
  private addHandoverGround(flat: (w: number, d: number, x: number, y: number, z: number, mat: THREE.Material, receiveShadow?: boolean) => void): void {
    const { landCarriers, rail, landside } = this.model
    // with tractors the pad starts behind the paving of their bays (#600)
    const pieces = landCarriers ? handoverGround(landCarriers, rail) : rail && !rail.gantries && landside?.track ? railGround(rail, landside.track.bays[0].z + TRACTOR_BAY_PAVED_M) : []
    if (pieces.length === 0) return
    const standard = (color: string) => this.track(new THREE.MeshStandardMaterial({ color, roughness: 0.9 }))
    const look: Record<GroundPiece['kind'], { y: number; mat: THREE.Material }> = {
      paving: { y: 0.025, mat: this.track(withGroundDetail(new THREE.MeshStandardMaterial({ color: '#7d8082', roughness: 0.95 }), 'concrete')) },
      apron: { y: 0.025, mat: this.track(withGroundDetail(new THREE.MeshStandardMaterial({ color: '#c9c4b8', roughness: 0.95 }), 'concrete')) },
      line: { y: 0.04, mat: standard('#eef0f2') },
      warning: { y: 0.04, mat: standard('#f2c94c') },
    }
    for (const { kind, x, z, w, d } of pieces) flat(w, d, x, look[kind].y, z, look[kind].mat, kind === 'paving' || kind === 'apron')
  }

  /** Wear where the machines drive (`groundWear.ts`) and the parked trailers and cars of the bare landside (`landsideLot.ts`). */
  private addWearAndLot(): void {
    const { graph, landside, landCarriers, rail, blockList: blocks, config } = this.model
    const wear = buildGroundWear({ graph, landside, landCarriers, rail, blocks, quayLengthM: config.quay.lengthM })
    this.track(wear.geometry)
    this.track(wear.material)
    this.scene.add(wear)
    const lot = landside && lotLayout(landside)
    const { store } = this
    if (lot || store) {
      const parked = { trailerPark: lot?.trailerPark, lines: [...(lot?.lines ?? []), ...(store?.lines ?? [])], trailers: [...(lot?.trailers ?? []), ...(store?.trailers ?? [])] }
      this.scene.add(buildLandsideLot(parked, (thing) => this.track(thing)))
    }
  }

  /** What a box's close-up and hero faces are painted from. `tint` (0xRRGGBB, -1 = none) is its colour-by colour. */
  private closeupSource(box: Omit<MarkingsInput, 'liveryIndex'>, livery: number, ownTone: BoxTone, tint: number): CloseupSource {
    const tinted = tint >= 0
    const tone = tinted ? null : ownTone
    const markings = describeMarkings({ ...box, liveryIndex: tinted ? undefined : livery }) // a tinted (colour by) box keeps its true line
    // the instanced box's tone falls on its lettering as well as its paint
    markings.side.lineColour = tonedColour(markings.side.lineColour, tone)
    return {
      markings,
      // the default mode's per-box tone too (#362), so the close-up and hero faces keep the instanced box's colour
      bodyColour: tinted ? `#${tint.toString(16).padStart(6, '0')}` : tonedColour(liveryBodyColour(livery), tone),
      code: tinted ? 0 : livery + toneFraction(tone),
    }
  }

  /** Puts the ground store's boxes in the instancer, in their liveries, or in one flat grey while a colour-by mode is on. */
  private placeStoredBoxes(): void {
    this.storedEpoch = this.colourEpoch
    const tint = this.colourBy === 'default' ? -1 : STORED_BOX_TINT
    this.store?.boxes.forEach((b, key) => this.containers.set(key, b.size, b.x, b.y, b.z, b.livery, b.yaw, tint, b.stacked, boxTone(b.id)))
  }

  /** Lane-graph overlay: every one-way edge with a chevron at its midpoint, plus node markers. */
  private buildLaneOverlay(): THREE.Group {
    const group = new THREE.Group()
    const { graph, landside, landCarriers } = this.model
    const points: number[] = []
    const y = 0.25
    const roads = [graph, ...(landside ? [landside] : []), ...(landCarriers ? [{ nodes: landCarriers.nodes, edges: Object.values(landCarriers.out).flat() }] : [])]
    for (const { nodes, edges } of roads) {
      for (const e of edges) {
        const a = nodes[e.from]
        const b = nodes[e.to]
        points.push(a.x, y, a.z, b.x, y, b.z)
        const len = Math.max(1e-6, Math.abs(b.x - a.x) + Math.abs(b.z - a.z))
        const dx = (b.x - a.x) / len
        const dz = (b.z - a.z) / len
        const mx = (a.x + b.x) / 2
        const mz = (a.z + b.z) / 2
        const s = Math.min(1.5, len / 4)
        points.push(mx - dx * s - dz * s, y, mz - dz * s + dx * s, mx, y, mz)
        points.push(mx - dx * s + dz * s, y, mz - dz * s - dx * s, mx, y, mz)
      }
    }
    const geom = this.track(new THREE.BufferGeometry())
    geom.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
    const lines = new THREE.LineSegments(geom, this.track(new THREE.LineBasicMaterial({ color: '#22d3ee' })))
    lines.renderOrder = 2
    group.add(lines)
    const nodeList = Object.values(graph.nodes)
    const nodes = new THREE.InstancedMesh(
      this.track(new THREE.BoxGeometry(0.8, 0.1, 0.8)),
      this.track(new THREE.MeshBasicMaterial({ color: '#0e7490' })),
      Math.max(1, nodeList.length),
    )
    nodeList.forEach((n, i) => {
      this.matrix.makeTranslation(n.x, y + 0.03, n.z)
      nodes.setMatrixAt(i, this.matrix)
    })
    this.disposables.push(nodes)
    group.add(nodes)
    group.visible = false
    this.scene.add(group)
    return group
  }

  /** One translucent plate per conflict zone, shown while that zone is reserved. */
  private buildZoneMeshes(): void {
    const mat = this.track(
      new THREE.MeshBasicMaterial({ color: '#f59e0b', transparent: true, opacity: 0.45, depthWrite: false }),
    )
    for (const zone of [...Object.values(this.model.graph.zones), ...Object.values(this.model.landside?.zones ?? {})]) {
      const m = new THREE.Mesh(this.track(new THREE.PlaneGeometry(zone.x1 - zone.x0, zone.z1 - zone.z0)), mat)
      m.rotation.x = -Math.PI / 2
      m.position.set((zone.x0 + zone.x1) / 2, 0.3, (zone.z0 + zone.z1) / 2)
      m.renderOrder = 3
      m.visible = false
      m.name = zone.id
      this.scene.add(m)
      this.zoneMeshes.set(zone.id, m)
    }
  }

  /** One translucent strip per ASC rail segment, shown while a crane holds it (colour per crane). */
  private buildRailMeshes(): void {
    this.railMaterials = ['#38bdf8', '#fb7185'].map((color) =>
      this.track(new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.5, depthWrite: false })),
    )
    for (const b of this.model.blockList) {
      for (const seg of this.model.railSegments(b.id)) {
        const m = new THREE.Mesh(this.track(new THREE.PlaneGeometry(ascSpanM(b.rows), seg.z1 - seg.z0)), this.railMaterials[0])
        m.rotation.x = -Math.PI / 2
        m.position.set(b.x, 0.35, (seg.z0 + seg.z1) / 2)
        m.renderOrder = 4
        m.visible = false
        m.name = seg.zone
        this.scene.add(m)
        this.railMeshes.set(seg.zone, m)
      }
    }
  }

  /**
   * Applies a quality profile (TT-19): sun shadow on/off and map size, container LOD range,
   * night-glow budget. Render resolution and the shadow switch of the renderer itself are
   * applied by `useTwinScene`; the sun shadow and the glow points are the atmosphere's (`AtmosphereRig.setQuality`).
   */
  setQuality(profile: QualityProfile): void {
    this.quality = profile
    this.atmosphere.setQuality(profile)
    setContactShadows(profile.contactShadows)
    setStackShade(profile.stackShade)
    this.containers.setLodOptions({ lod0DistanceM: profile.lod0DistanceM, lod0Cap: profile.lod0Cap, closeupDistanceM: profile.closeupDistanceM, closeupFaceBudget: profile.closeupFaceBudget })
    this.hero.setLimits({ boxes: profile.heroBoxes, stillBoxes: profile.heroStillBoxes })
    this.heroEquipment.setCaps(profile)
  }

  get qualityProfile(): QualityProfile {
    return this.quality
  }

  /** Apply the time-of-day lighting (day/dusk/night; cheap, call when it changes). */
  setLighting(l: Lighting): void {
    this.atmosphere.apply(l)
  }

  /** Moves the waves and clouds on by `dt` real seconds (they stand still while the sim is paused). */
  advanceSurface(dt: number): void {
    this.atmosphere.sky.surfaceTime.value += dt
  }

  /** Before a draw: whether the sun's shadow map must be drawn again (`AtmosphereRig.updateShadow`). */
  updateShadow(camera: THREE.PerspectiveCamera, content: string, always: boolean): boolean {
    return this.atmosphere.updateShadow(camera, this.shadowGround, content, always)
  }

  /** Gives the atmosphere the GPU renderer for the sky reflections (#248); a headless host never calls it. */
  attachRenderer(renderer: THREE.WebGLRenderer): void {
    useStackMap(this.stackMap)
    this.atmosphere.attachRenderer(renderer)
  }

  atmosphereState(): AtmosphereState & { backdrop: { kind: BackdropKind; parts: string[]; models: Backdrop['models'] } } {
    return { ...this.atmosphere.state(), backdrop: { kind: this.backdrop.kind, parts: [...this.backdrop.parts], models: this.backdrop.models } }
  }

  /** Colour by (#130): applies to yard, vessel and vehicle boxes in 3D (all LODs, the close-up too) and to the ROB boxes; the ROB display (#168) says how the ROB boxes are drawn (`hide` removes them). */
  setColourBy(mode: ColourBy, robDisplay: RobDisplay): void {
    this.robDisplay = robDisplay
    if (mode === this.colourBy) return
    this.colourBy = mode
    this.colourEpoch++
  }

  /** The colour-by tint of box `i` at `t` (0xRRGGBB, -1 = its livery). Static modes are cached per mode; time-based ones per 30 sim seconds, within a per-frame budget. */
  private bookingsVersion = 0
  private tintOf(i: number, id: string, t: number, budget: { left: number }): number {
    const mode = this.colourBy
    if (mode === 'default') return -1
    if (this.bookingsVersion !== this.model.bookingsVersion) {
      this.bookingsVersion = this.model.bookingsVersion
      this.colourEpoch++
    }
    const timeBased = isTimeBased(mode)
    const bucket = timeBased ? Math.floor(t / COLOUR_BUCKET_S) : 0
    if (this.tintEpoch[i] === this.colourEpoch && this.tintBucket[i] === bucket) return this.tint[i]
    if (timeBased && budget.left <= 0) {
      this.colourPending = true
      return this.tintEpoch[i] === this.colourEpoch ? this.tint[i] : -1
    } // over budget: a bucket stale (or still the livery after a mode switch), refreshed in the next frames
    budget.left--
    this.tint[i] = hexToInt(colourOf(mode, this.model.colourSubjectAt(id, t, timeBased), t, this.colourCtx).hex)
    this.tintEpoch[i] = this.colourEpoch
    this.tintBucket[i] = bucket
    return this.tint[i]
  }

  setOverlays(next: OverlayState): void {
    this.overlays = { ...next }
    this.laneOverlay.visible = next.laneGraph
  }

  update(t: number, selectedId: string | null, cameraPosition: THREE.Vector3, frustum?: THREE.Frustum, screen?: LabelScreen): void {
    const model = this.model
    const containers = this.containers
    // Containers first: what each spreader carries decides its configuration (20 / 40 / twin-20).
    const wantsOwners = this.renderers.some((r) => r.renderer.wantsContainerOwners)
    const loads = new Map<string, { count: number; size: string }>()
    const carried = new Map<string, number>()
    const colourBudget = { left: COLOUR_BUDGET_PER_FRAME }
    const ids = model.containerIds
    // Which boxes to pose (#250): a box at rest is posed when its custody changes, a carried one every frame, a vessel's when its placement changes.
    const timeBased = isTimeBased(this.colourBy)
    // A time-based mode re-tints only when its bucket turns over or a pass ran out of colour budget; in between, posing stays by custody (#250), not every box every frame.
    const colourBucket = timeBased ? Math.floor(t / COLOUR_BUCKET_S) : 0
    const full = this.posedT === null || t < this.posedT || this.posedEpoch !== this.colourEpoch || (timeBased && (colourBucket !== this.posedBucket || this.colourPending))
    if (full) this.colourPending = false
    if (this.storedEpoch !== this.colourEpoch) this.placeStoredBoxes()
    let visit: Iterable<number>
    if (full) {
      visit = ids.keys()
      this.moving.clear()
      this.vesselBoxes.clear()
      this.yardReefers.clear()
      this.boxVessel.length = 0
      this.vesselSig.clear()
    } else {
      const set = new Set<number>(model.custodyChanges(this.posedT as number, t, this.posedSeq))
      for (const i of this.moving) {
        if (set.has(i) || !frustum || ids[i] === selectedId) {
          set.add(i)
          continue
        }
        // a moving box out of view, and too far from the view to have reached it since it was last posed, is not posed (its cached position stays)
        const reach = POSE_CULL_SLACK_M + MAX_BOX_SPEED_MS * Math.abs(t - (this.posedAt[i] ?? t))
        if (containers.nearFrustum(this.storedBoxes + i, frustum, reach)) set.add(i)
      }
      for (let i = this.posedCount; i < ids.length; i++) set.add(i)
      for (const v of model.vesselIds) {
        const p = model.vesselPlacement(v, t)
        const sig = p ? `${p.x},${p.zOffset},${p.yaw},${p.status}` : '-'
        if (this.vesselSig.get(v) === sig) continue
        this.vesselSig.set(v, sig)
        for (const i of this.vesselBoxes.get(v) ?? []) set.add(i)
      }
      visit = set
    }
    if (full) for (const v of model.vesselIds) {
      const p = model.vesselPlacement(v, t)
      this.vesselSig.set(v, p ? `${p.x},${p.zOffset},${p.yaw},${p.status}` : '-')
    }
    this.posedSeq = model.custodyLogLength()
    for (const i of visit) {
      const id = ids[i]
      const c = model.containerPose(id, t)
      if (model.isReefer(id)) {
        this.reeferUnits.set(i, c && { ...c, size: model.containerSize[id] })
        if (c?.yard) this.yardReefers.set(i, { id: 'fans', machine: 'reefer', motion: 'idle', x: c.x, y: c.y, z: c.z })
        else this.yardReefers.delete(i)
      }
      const rest = model.poseRest
      if (rest === 0) {
        this.moving.add(i)
        this.posedAt[i] = t
      } else this.moving.delete(i)
      const was = this.boxVessel[i]
      const now = rest === 2 ? model.poseVessel : undefined
      if (was !== now) {
        if (was !== undefined) this.vesselBoxes.get(was)?.delete(i)
        if (now !== undefined) {
          let set = this.vesselBoxes.get(now)
          if (!set) this.vesselBoxes.set(now, (set = new Set()))
          set.add(i)
        }
        this.boxVessel[i] = now
      }
      if (!c) {
        containers.remove(this.storedBoxes + i)
        continue
      }
      if (model.isReefer(id)) containers.coverFront(this.storedBoxes + i)
      this.containerLivery[i] ??= liveryIndexForBox(id, model.containerLine[id], model.isReefer(id))
      this.containerTone[i] ??= boxTone(id, this.containerLivery[i] === WHITE_TILE && model.isReefer(id))
      containers.set(this.storedBoxes + i, model.containerSize[id], c.x, c.y, c.z, this.containerLivery[i], c.yaw, this.tintOf(i, id, t, colourBudget), c.yard === true, this.containerTone[i])
      if (c.carriedBy) carried.set(c.carriedBy, CONTAINER_DIMS[model.containerSize[id]].height)
      if (wantsOwners && rest === 0) {
        const owner = model.poseOwner // set by the pose above: no second custody lookup (#257)
        if (owner) {
          const key = `${owner.kind}:${owner.id}`
          const l = loads.get(key)
          loads.set(key, { count: (l?.count ?? 0) + 1, size: model.containerSize[id] })
        }
      }
    }
    this.posedT = t
    this.posedEpoch = this.colourEpoch
    if (full) this.posedBucket = colourBucket
    this.posedCount = ids.length
    containers.end(cameraPosition, frustum)
    this.reeferUnits.update(cameraPosition)

    this.lastT = t
    this.atmosphere.update(t)
    this.wakes.update(t)
    this.infrastructure.update(cameraPosition) // far tier (#249)
    this.sounds.length = 0
    let nearest: SoundSource | undefined
    let best = Infinity
    for (const fan of this.yardReefers.values()) {
      const d2 = (fan.x - cameraPosition.x) ** 2 + (fan.y - cameraPosition.y) ** 2 + (fan.z - cameraPosition.z) ** 2
      if (d2 < best) {
        best = d2
        nearest = fan
      }
    }
    if (nearest) this.sounds.push(nearest)
    const frame: KindFrame = { t, cameraPosition, lodScale: this.quality.lodScale, carried, loads, live: this.live, flashOn: beaconFlashOn(performance.now()), colour: { mode: this.colourBy, robDisplay: this.robDisplay, ctx: this.colourCtx }, formatNumber: this.formatNumber, offerHeroEquipment: (offer) => this.heroEquipment.offer(offer, cameraPosition), sounds: this.sounds }
    this.heroEquipment.begin()
    for (const { renderer } of this.renderers) renderer.update(frame)
    this.heroEquipment.update(cameraPosition, performance.now())
    this.shots.update(model, t, this.live, performance.now(), this.sounds) // twistlock clunk, landing thud, air brake
    this.sounds.push(HARBOUR_SOURCE) // harbour ambience: not positional, always faint
    this.gulls.update(performance.now(), this.sounds)
    this.reservedZones = 0
    const active = this.overlays.reservations ? model.activeReservations(t) : {}
    for (const [zone, mesh] of this.zoneMeshes) {
      mesh.visible = zone in active
      if (mesh.visible) this.reservedZones++
    }

    this.reservedRailSegments = 0
    const holders = this.overlays.ascRail ? model.activeReservations(t) : {}
    for (const [zone, mesh] of this.railMeshes) {
      const holder = holders[zone]
      mesh.visible = holder !== undefined
      if (mesh.visible) {
        this.reservedRailSegments++
        mesh.material = this.railMaterials[ascIndexOf(holder) === 1 ? 0 : 1]
      }
    }
    this.layers.update(t, this.overlays, screen, selectedId)
    this.updateSelection(selectedId, t)
  }

  private updateSelection(id: string | null, t: number): void {
    const b = id ? entityBounds(this.model, id, t) : null
    if (!b) {
      this.selection.visible = false
      return
    }
    this.selection.scale.set(b.sx, b.sy, b.sz)
    this.selection.position.set(b.x, b.y, b.z)
    this.selection.rotation.y = b.yaw
    this.selection.visible = true
  }

  /** A reasonable camera target for the whole scene (between the first STS and the yard when there are SHCs). */
  /** The opening camera's offset from `overviewTarget()`: the terminal's own pose, or null for the generic one. */
  defaultCameraOffset(): Vec3 | null {
    return this.scenery.defaultCameraOffset ?? null
  }

  overviewTarget(): Vec3 {
    const s = this.model.config.sts[0]
    const x = s ? s.gantryX : this.model.config.quay.lengthM / 2
    const block = this.model.config.yard?.blocks[0]
    if (block && this.model.shcIds.length > 0) return { x: (x + block.x) / 2, y: 8, z: 30 }
    return { x, y: 10, z: 5 }
  }

  /**
   * Where the draw calls go (dev/perf tool): visible, in-frustum drawables grouped by top-level
   * scene child (its name, else its type) and geometry type, with object and triangle counts.
   * Shadow-pass draws are not counted, so the main-pass total is what `renderer.info` reports without shadows.
   */
  drawBreakdown(frustum: THREE.Frustum): Record<string, { objects: number; triangles: number }> {
    const out: Record<string, { objects: number; triangles: number }> = {}
    for (const top of this.scene.children) {
      const label = top.name || top.type
      top.traverseVisible((o) => {
        const m = o as THREE.Mesh
        if (!m.isMesh && !(o as THREE.Line).isLine && !(o as THREE.Points).isPoints) return
        if (m.frustumCulled && !frustum.intersectsObject(m)) return
        const key = `${label}/${m.geometry.type}`
        const g = m.geometry
        const tris = (g.index ? g.index.count : g.getAttribute('position').count) / 3
        const entry = (out[key] ??= { objects: 0, triangles: 0 })
        entry.objects++
        entry.triangles += tris * ((o as THREE.InstancedMesh).isInstancedMesh ? (o as THREE.InstancedMesh).count : 1)
      })
    }
    return out
  }

  /** Boxes with close-up markings last frame, and how many marking faces that is (#119, #143). */
  closeupCount(): number {
    return this.containers.stats().closeup
  }

  closeupFaceCount(): number {
    return this.containers.stats().closeupFaces
  }

  /** Hero marking resolution (#260): `sharp` (about 4x the close-up level) or `standard` (today's); the second shedding step for Auto (#261). */
  setHeroMarkStep(step: HeroMarkStep): void {
    this.hero.setMarkStep(step)
  }

  get heroMarkStep(): HeroMarkStep {
    return this.hero.markStep
  }

  /** True when the hero levels have nothing more to bring in for this view (`HeroLevel.settled`, `HeroEquipmentLevel.settled`). */
  heroSettled(): boolean {
    return this.hero.settled && this.heroEquipment.settled
  }

  /** Hero equipment pieces (spreaders and SHC bodies) in the scene last frame (#273, #275). */
  heroEquipmentCount(): number {
    return this.heroEquipment.count
  }

  /** Hero faces drawn last frame (#258). */

  heroFaceCount(): number {
    return this.containers.stats().heroFaces
  }

  /** Sound sources of the last frame (machine positions and motion states) for the sound mixer. */
  soundSources(): readonly SoundSource[] {
    return this.sounds
  }

  /** Switch the containers from the placeholders to these LOD meshes (the GLBs, once loaded). */
  useContainerAssets(assets: ContainerAssets): void {
    this.containers.setAssets(assets)
  }

  /** Boxes posed and container instance bytes handed to the GPU upload in the last update (#246). */
  poseCounters(): { boxesPosed: number; instanceBytes: number } {
    const c = this.containers.stats()
    return { boxesPosed: c.posed, instanceBytes: c.instanceBytes }
  }

  /** The boxes the container instancer wrote at the last update (needs `recordDrawnBoxes(true)`): the drawn-box reference test. */
  drawnBoxes(): readonly DrawnBox[] {
    return this.containers.drawnBoxes().flatMap((b) => (b.key < this.storedBoxes ? [] : { ...b, key: b.key - this.storedBoxes }))
  }

  recordDrawnBoxes(on: boolean): void {
    this.containers.setDrawnRecording(on)
  }

  stats(): SceneStats {
    const c = this.containers.stats()
    const heroPieces = this.heroEquipment.describeAll()
    const kinds =Object.assign({}, ...this.renderers.map((r) => r.renderer.stats())) as Partial<SceneStats>
    return {
      ...kinds,
      containers: c.drawn - this.storedBoxes,
      groundStore: { boxes: this.storedBoxes, trailers: this.store?.trailers.length ?? 0 },
      wakes: this.wakes.visibleIds(),
      infrastructure: this.infrastructure.stats(),
      gantryBeacons: this.beacons.stats(),
      overlays: { ...this.overlays },
      reservedZones: this.reservedZones,
      reservedRailSegments: this.reservedRailSegments,
      layers: this.layers.stats(),
      containerLods: { lod0: c.lod0, lod1: c.lod1, closeup: c.closeup, closeupFaces: c.closeupFaces, heroFaces: c.heroFaces, heroPrepared: c.heroPrepared, heroDrawCalls: c.heroCost.drawCalls, heroTriangles: c.heroCost.triangles, heroMarkStep: c.heroMarks.step, heroMarkPages: c.heroMarks.pages, heroMarkTiles: c.heroMarks.tiles, heroMarkDrawCalls: c.heroMarks.drawCalls, heroMarkBytes: c.heroMarks.texelBytes, culled: c.culled },
      containerAssets: c.assets,
      heroEquipment: this.heroEquipment.count,
      heroPieces,
      ...heroPieceAliases(heroPieces),
    } as SceneStats
  }

  /** Rig state per equipment kind as last drawn (`EquipmentKindDef.rigKey` names it in the dev API); empty until a kind's GLB has loaded. */
  renderedRigs(): Record<string, Record<string, unknown>> {
    return Object.fromEntries(this.renderers.map(({ def, renderer }) => [def.kind, renderer.rigState()]))
  }

  /** Livery, size and LOD drawn per container id at the last update. */
  renderedLiveries(): Record<string, RenderedLivery> {
    const out: Record<string, RenderedLivery> = {}
    this.model.containerIds.forEach((id, i) => {
      const r = this.containers.renderedContainer(this.storedBoxes + i)
      const centre = r && this.model.containerCentre(id, this.lastT)
      if (r && centre) out[id] = { index: r.livery, size: r.size, lod: r.lod, tint: r.tint, centre }
    })
    return out
  }

  dispose(): void {
    this.disposed = true
    // first: the hero pieces go before the kind renderers free what they share (the hero SHC body wears its rig's
    // plate material, which `ShcRig.dispose()` frees; tests/hero-equipment-level.test.ts checks this order)
    this.heroEquipment.dispose()
    this.atmosphere.dispose()
    this.backdrop.dispose()
    this.wakes.dispose()
    this.infrastructure.dispose()
    for (const { renderer } of this.renderers) renderer.dispose()
    for (const d of this.disposables) d.dispose()
    this.containers.dispose()
    this.reeferUnits.dispose()
    this.layers.dispose()
    this.disposables = []
  }
}
