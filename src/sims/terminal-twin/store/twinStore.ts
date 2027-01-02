/**
 * Terminal Twin Pinia store: the UI-facing facade over the run.
 *
 * Small UI state is reactive (phase, setup, clock, speed, engine info). The
 * TwinController, SceneModel, worker and Three.js view live outside
 * reactivity (closure variables / markRaw); large collections such as the
 * recent-event buffer use shallowRef + triggerRef (Box Empire pattern).
 */
import type { ViewPresetName } from '../modules/viewPresets'
import type { CameraPose } from '../modules/cameraKeys'
import type { CameraKey } from '../modules/shortcuts'
import { defineStore } from 'pinia'
import { computed, markRaw, reactive, ref, shallowRef, triggerRef, watch } from 'vue'
import { useAudioStore } from '@/stores/audio'
import { fixtures } from '../scenario/fixtures'
import { type ScenarioOverrides } from '../scenario/overrides'
import { composeScenario } from '../scenario/compose'
import { presets } from '../terminals/presets'
import type { YardSetup } from '../scenario/builder'
import type { ContainerSize, DisplaySettings, EndConditions, ScenarioConfig, ShcKinematics } from '../scenario/types'
import { EXPORT_FILES, ScenarioValidationError, stsBoom, validateScenario, type BoxWait, type ContainerState, type CranePlanView, type PlanAccuracy, type EngineEvent, type SimSnapshot, type ExportKind, type HeadlineKpis, type Highlight, type KpiReport, type KpiSeriesReport, type TruckState, type VesselState } from '../engine'
import type { BreakpointHit, Checkpoint, Delta, EngineInfo, EventSummary } from '../worker/protocol'
import { parseBreakpointInput, type Breakpoint, type BreakpointKind } from '../modules/breakpoints'
import { boxWaitId, type BoxWaitRef, type CraneBoxWait } from '../modules/craneBoxWait'
import type { CraneWork } from '../modules/craneWork'
import { createLocationNotation } from '../modules/locationNotation'
import { defaultBay, type BayPlan, type BayViewData, type BayViewMode } from '../modules/bayView'
import { bayViewDataAt } from '../modules/bayViewScene'
import { ALL_TRUCKS, buildGateBook, type GateBook, type GateBookData, type GateFilter, type GateView } from '../modules/gateBookings'
import { loadColourBySettings, saveColourBySettings, type ColourBy, type RobDisplay } from '../modules/colourBySettings'
import { describeEntity, entityKind, entityQueryKind, transitWorldOf, type EntityExtras, type EntityView } from '../modules/entityInspector'
import { EQUIPMENT_KINDS } from '../modules/equipmentKinds'
import { describeEvent, type EventDescription } from '../modules/eventInspector'
import { FEED_BUFFER_CAP } from '../modules/eventFeed'
import type { Bucketing, KpiGroupId } from '../modules/dashboardModel'
import { defaultSaveName as plainSaveName, exportFileName, makeConfigSave, makeSnapshotSave, parseSaveFile, planLoad, saveFileName, SaveFormatError, type SaveFile, type SaveMeta, type SaveType } from '../persistence/saves'
import { openSaveStore, StorageUnavailableError, type SaveStore } from '../persistence/saveStore'
import { DEFAULT_SPEED, TwinController } from '../modules/twinController'
import { loadStrictChecks, saveStrictChecks } from '../modules/strictChecksSetting'
import { loadDisplaySettings, runConfigFor, saveDisplaySettings } from '../i18n/display'
import { createFormatter } from '../i18n/format'
import { t, type MessageKey, type MessageParams } from '../i18n/messages'
import { DEFAULT_SCENARIO_NAME } from '../terminals/catalogue'
import { startDateOf } from '../modules/startDate'
import { readLastScenario } from '../modules/lastScenario'
import { figuresOfRun, type RunFigures } from '../modules/runFigures'
import type { GuideSection } from '../modules/guideSections'
import { hasRoadTrucks } from '../modules/viewPresets'
import { RUN_TO_EVENTS, type RunToEvent } from '../modules/runToEvents'
import { trucksLeaving } from '../modules/unfinishedWork'
import { NO_OVERLAYS, type OverlayState } from '../modules/overlays'
import type { RenderedLivery, SceneStats } from '../modules/sceneRenderer'
import { CuePlanner } from '../modules/cues'
import { readSamples, saveSamples, type Sample } from '../modules/soundSettings'
import { SoundPlayer } from '../modules/soundPlayer'
import { PositionalSound } from '../modules/positionalSound'
import type { AtmosphereState } from '../modules/atmosphereRig'
import type { BackdropKind } from '../modules/backdrop'

export type TwinPhase = 'setup' | 'running'
/** What the dashboard has rendered (read by the dev API and smoke tests). */
export interface DashboardRendered {
  chartLibLoaded: boolean
  /** KPI charts currently drawn (ids) and the lines in each. */
  charts: { kpiId: string; lines: string[]; points: number; zoom: { start: number; end: number } | null; drawn: boolean }[]
  heatmap: { blocks: string[]; hours: number[]; values: Record<string, (number | null)[]>; liveFill: Record<string, number> } | null
  gantt: { rows: string[]; bars: { row: string; phase: string; startS: number; endS: number }[] } | null
  /** The landside summary table rows (TT-R18), only while the Landside group is shown. */
  landside: { id: string; value: number; unit: string }[] | null
}

/** What a click or tap in the 3D view landed on: an entity, the gatehouse, or nothing. */
export interface Picked {
  id: string | null
  gatehouse: boolean
}

/** How long the label of a tapped machine stays (ms). */
const TAP_LABEL_MS = 6000

export interface ScenarioChoice {
  /** Fixture or preset name. */
  name: string
  /** The settings differ from the scenario as shipped: its saves and downloads say so. */
  edited?: boolean
  /** The settings came from a saved or imported file, which does not say how they differ from the scenario it names. */
  fromFile?: boolean
  /** The config of a saved or imported file, in place of the scenario it names: the edits below go on top of it (#670). */
  base?: ScenarioConfig
  seed: number
  /** ISO date-time of sim t = 0. */
  startDateTime: string
  /** Setup-dialog edits: quay length, STS count, vessel table. */
  overrides?: ScenarioOverrides
  /** SHC fleet overrides from the setup dialog (scenarios with SHCs only). */
  shc?: { count: number; kinematics: ShcKinematics; twinCarry?: boolean }
  /** Yard block and ASC overrides from the setup dialog (scenarios with yard blocks only). */
  yard?: YardSetup
  /** End conditions from the setup dialog (replace the scenario's own). */
  endConditions?: EndConditions
}

/** The headline KPIs and highlights the strip and report show. */
export interface KpiHeadlineState {
  headline: HeadlineKpis
  highlights: Highlight[]
}

/** Everything the final report shows (fetched once the run has ended). */
export interface FinalReportData extends KpiHeadlineState {
  kpis: KpiReport
  series: KpiSeriesReport
  eventLogHash: string
  /** Plan accuracy per vessel (#288). */
  planAccuracy: PlanAccuracy[]
  /** Trucks out of the gate and driving off at the end. */
  trucksLeaving: number
  /** The run in a few figures: to copy, and to pin as the baseline. */
  run: RunFigures
}

/** What the 3D view registers so the dev API can reach it. */
export interface TwinView {
  /** Aim at an entity, keeping the view direction (and, if given, at `distanceM`). */
  cameraTo(entityId: string, distanceM?: number): boolean
  /** Frame a view preset (V11-05); false when the scene has no such region (no landside for the gate view). */
  viewPreset(preset: ViewPresetName): boolean
  /** The entity under a viewport point (client coordinates) at the displayed time, or null. */
  pickAt(clientX: number, clientY: number): string | null
  /** Viewport (client) coordinates of an entity's centre; null when it is not drawn or off screen. */
  screenPoint(entityId: string): { x: number; y: number } | null
  /** The orbit camera: where it looks, how far, the heading and the angle from straight up; null without a 3D view. */
  cameraPose(): CameraPose | null
  /** Put the orbit camera at a pose (the benchmark's fly-through, #254). */
  setCameraPose(pose: CameraPose): void
  /** True when the hero level has nothing more to bring in for the current view. */
  heroSettled(): boolean
  /** Hero marking resolution (#260): 'sharp' or 'standard'; the step in force. */
  setHeroMarkStep(step: 'sharp' | 'standard'): void
  readonly heroMarkStep: 'sharp' | 'standard'
  /** Draw exactly one frame of the scene as last updated (works with `?render=off`) and refresh the draw-call and triangle counters; null without a 3D view. */
  renderOnce(): RenderInfo | null
  /** GPU ms of the frames drawn since the last call; measured only while a benchmark runs, null where the browser has no GPU timer. */
  takeGpuTimes(): number[] | null
  /** Rendered entity counts plus frames rendered so far and the last frame's draw calls/triangles; null without a 3D view. */
  stats(): (SceneStats & { frames: number; render: RenderInfo }) | null
  /** Livery index, size and LOD drawn per container; null without a 3D view. */
  liveries(): Record<string, RenderedLivery> | null
  /** Rig state per entity, per equipment kind (`EquipmentKindDef.rigKey` names the dev-API key); null without a 3D view. */
  rigs(): Record<string, Record<string, unknown>> | null
  /** Where the draw calls go: visible drawables per scene group and geometry type (TT-19 perf tool); null without a 3D view. */
  drawBreakdown(): Record<string, { objects: number; triangles: number }> | null
  /** Time-of-day lighting state and the backdrop in use (TT-21); null without a 3D view. */
  atmosphere(): (AtmosphereState & { backdrop: { kind: BackdropKind; parts: string[]; models: 'procedural' | 'glb' } }) | null
}

/** The banner shown on a vessel departure or when the scenario completes (TT-21). */
export interface TwinBanner {
  id: number
  kind: 'departure' | 'complete'
  vesselName: string
}

/** The last rendered frame (main pass + shadow pass), from `renderer.info`. */
export interface RenderInfo {
  calls: number
  triangles: number
}

const RECENT_EVENTS_CAP = FEED_BUFFER_CAP
/** Below this window width (CSS px) the event feed and the inspector are not open together: they would leave the 3D view a strip. */
const TWO_SIDE_PANELS_PX = 1100
const TOAST_MS = 1600
/** The final report opens with this one: time to read both. */
const NOT_REACHED_TOAST_MS = 8000
const KPI_POLL_MS = 1000

/** localStorage, or null where it is unavailable (private mode, blocked, tests). */
export function browserStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

function browserLanguages(): readonly string[] {
  return typeof navigator === 'undefined' ? [] : (navigator.languages ?? [navigator.language])
}

/** Fixtures and presets offered by the setup dialog. */
export function scenarioCatalogue(): { name: string; kind: 'fixture' | 'preset'; description: string }[] {
  return [
    ...Object.values(fixtures).map((f) => ({ name: f.name, kind: 'fixture' as const, description: f.description })),
    ...Object.entries(presets).map(([name, build]) => ({ name, kind: 'preset' as const, description: build().description })),
  ]
}

export function resolveScenario(name: string): ScenarioConfig {
  const fixture = fixtures[name]
  if (fixture) return fixture
  const preset = presets[name]
  if (preset) return preset()
  throw new Error(`Unknown fixture or preset: ${name}`)
}

export function randomSeed(): number {
  return Math.floor(Math.random() * 2 ** 31)
}

/** An inspected event with its cause chain (newest first, root last). */
export interface InspectedEvent {
  chain: EventDescription[]
  /** Which chain entry the inspector shows. */
  index: number
}

export const useTwinStore = defineStore('terminal-twin', () => {
  const phase = ref<TwinPhase>('setup')
  /** Goes up whenever a run starts afresh (a load or a reset), for windows that must not outlive a run. */
  const runCount = ref(0)
  // a fresh load selects the scenario this device started last, else the TTI baseline (#156), with its own seed
  const firstScenario = readLastScenario(browserStorage()) ?? DEFAULT_SCENARIO_NAME
  const choice = ref<ScenarioChoice>({
    name: firstScenario,
    seed: resolveScenario(firstScenario).seed,
    startDateTime: startDateOf(firstScenario).toISOString(),
  })
  /** Settings changed on the start screen or in the dialog, by scenario (`useSetupDraft`), kept until the page closes. */
  const keptEdits = reactive(new Map<string, string>())
  /** Whether a scenario has been loaded (so the setup dialog can be cancelled). */
  const hasScenario = ref(false)
  /** The loaded scenario has SHCs (shows the SHC overlay toggles). */
  const hasShcs = ref(false)
  const loading = ref(false)
  const displayTime = ref(0)
  const speed = ref(DEFAULT_SPEED)
  /** The speed playback really runs at (below `speed` while the engine cannot keep up, #251). */
  const achievedSpeed = ref(DEFAULT_SPEED)
  const paused = ref(true)
  const busy = ref(false)
  const info = shallowRef<EngineInfo | null>(null)
  const error = ref<string | null>(null)
  const selectedId = ref<string | null>(null)
  const recentEvents = shallowRef<EventSummary[]>(markRaw([]))
  /** 3D debug overlays (lane graph, active reservations). */
  const overlays = ref<OverlayState>({ ...NO_OVERLAYS })
  /** Locale + units: browser defaults on first open, then the remembered choice. Display only. */
  /** "Strict checks" (#252): the engine checks every event, not only by sweeps; applies from the next run. Remembered. */
  const strictChecks = ref(loadStrictChecks(browserStorage()))
  function setStrictChecks(on: boolean): void {
    strictChecks.value = on
    saveStrictChecks(browserStorage(), on)
  }
  const display = ref<DisplaySettings>(loadDisplaySettings(browserStorage(), browserLanguages()))
  /** Formatter for the current display settings (Intl objects; rebuilt when they change). */
  const fmt = computed(() => markRaw(createFormatter(display.value)))
  /** Size of a container of the loaded run (for the yard bay number of a slot). */
  const containerSizeOf = (id: string): ContainerSize | undefined => controller?.model?.containerSize[id]
  /** Maritime notation of the loaded scenario's slots (display only; ids stay internal). */
  const locations = computed(() => markRaw(createLocationNotation(config.value ?? { vessels: [] })))
  /** The SI config of the loaded scenario, with the current display settings (what a save stores). */
  const config = shallowRef<ScenarioConfig | null>(null)
  /** Keyboard-driven view state (TT-16 dashboard and TT-18 overlays/follow camera build on these). */
  const following = ref(false)
  /** "Follow next truck" was asked and no truck arrival at or after `followNextFrom` is known yet (resolved in `sync`). */
  const followNextPending = ref(false)
  let followNextFrom = 0
  const overlaysVisible = ref(true)
  /** The Dashboard's Charts tab (TT-16). Which page the Dashboard shows is `infoStore.ts`. */
  const dashboardGroup = ref<KpiGroupId>('quay')
  const dashboardBucketing = ref<Bucketing>('hour')
  const dashboardRendered = shallowRef<DashboardRendered | null>(null)
  const helpOpen = ref(false)
  /** The user guide (`docs/user-guide.md`), over the start screen or a run. */
  const guideOpen = ref(false)
  /** The part the guide opens at; null at the top. */
  const guideSection = ref<GuideSection | null>(null)
  const toast = ref<{ id: number; text: string } | null>(null)
  let toastTimer: ReturnType<typeof setTimeout> | null = null

  /** Headline KPIs of the engine's current state (null until the first poll). */
  const kpi = shallowRef<KpiHeadlineState | null>(null)
  /** The final report data, once the run has ended. */
  const finalReport = shallowRef<FinalReportData | null>(null)
  const reportOpen = ref(true)
  /** The run pinned in the final report to compare later ones with (#634): kept over resets and new runs, until the page closes. */
  const baseline = shallowRef<RunFigures | null>(null)
  function setBaseline(run: RunFigures | null): void {
    baseline.value = run
  }
  /** The run is over and the display has reached its end: only Reset and New Scenario remain. */
  const runEnded = computed(() => {
    const i = info.value
    return !!i && i.status !== 'ready' && displayTime.value >= (i.endT ?? i.now)
  })
  /** Debugger (TT-18): breakpoints, the one that paused playback, panels, inspected event and selection. */
  const breakpoints = ref<Breakpoint[]>([])
  const breakHit = shallowRef<BreakpointHit | null>(null)
  const feedOpen = ref(false)
  const inspectorOpen = ref(false)
  // there is room for one of the two beside the 3D view: the one opened last stays
  const oneSidePanel = (): boolean => typeof window !== 'undefined' && window.innerWidth < TWO_SIDE_PANELS_PX
  watch(inspectorOpen, (open) => {
    if (open && oneSidePanel()) feedOpen.value = false
  })
  watch(feedOpen, (open) => {
    if (open && oneSidePanel()) closeInspector()
  })
  const feedFilter = ref('')
  const inspectedEvent = shallowRef<InspectedEvent | null>(null)
  /** Counts requests to show or clear an event: an answer that arrives after a later one is dropped. */
  let inspectSeq = 0
  /** What a finger last tapped in the 3D view, named by a label until it is tapped or times out; and where on the canvas (px). */
  const tapped = shallowRef<Picked | null>(null)
  const tappedAt = shallowRef<{ x: number; y: number } | null>(null)
  let tapTimer: ReturnType<typeof setTimeout> | null = null
  const entityView = shallowRef<EntityView | null>(null)
  let nextBreakpointId = 1

  /** Bay viewer (spec #106, #115): the vessel it shows, the bay (internal index), the colour mode and the vessel's data. */
  const bayViewerVesselId = ref<string | null>(null)
  const bayViewerBay = ref(0)
  const bayViewData = shallowRef<BayViewData | null>(null)
  /** Discharge plan | Load plan (#162): Discharge on every run start, kept while clicking between vessels in a run. */
  const bayPlan = ref<BayPlan>('discharge')
  /** Bays | Crane plan (#288): kept for the run like the plan switch. */
  const bayViewMode = ref<BayViewMode>('bays')
  const cranePlanData = shallowRef<CranePlanView | null>(null)
  const craneWorkData = shallowRef<CraneWork[]>([])
  let bayViewBusy = false

  /** Re-read the shown vessel from the engine, at the 3D display time (the viewer calls this at a low rate while open). */
  async function refreshBayView(): Promise<void> {
    const id = bayViewerVesselId.value
    const c = controller
    if (!id || !c?.model || bayViewBusy) return
    bayViewBusy = true
    try {
      const [plan, work, data] = await Promise.all([
        c.query<CranePlanView | null>('cranePlan', id),
        c.query<CraneWork[]>('craneWork', id),
        c.query<BayViewData>('bayView', id),
      ])
      if (bayViewerVesselId.value === id) {
        cranePlanData.value = plan ? markRaw(plan) : null
        craneWorkData.value = markRaw(work)
      }
      // the engine runs ahead of the display: show the vessel as the 3D scene draws it now (#159)
      if (bayViewerVesselId.value === id && c.model) bayViewData.value = markRaw(bayViewDataAt(data, c.model, c.displayTime))
    } catch {
      // the scenario was replaced meanwhile: the next refresh shows the new state
    } finally {
      bayViewBusy = false
    }
  }

  /** Open the bay viewer on a vessel, at its first bay with work to do (the bay stays when the same vessel is reopened). */
  async function openBayViewer(vesselId: string): Promise<void> {
    const same = bayViewerVesselId.value === vesselId
    bayViewerVesselId.value = vesselId
    if (!same) {
      bayViewData.value = null
      cranePlanData.value = null
      craneWorkData.value = []
    }
    await refreshBayView()
    if (!same && bayViewData.value) bayViewerBay.value = defaultBay(bayViewData.value, bayPlan.value)
  }

  function setBayViewMode(mode: BayViewMode): void {
    bayViewMode.value = mode
  }

  /** A package of the Crane plan or a card of Whole ship was clicked: land on its bay in This bay. */
  function showBayFromPlan(bay: number): void {
    bayViewerBay.value = bay
    bayViewMode.value = 'bays'
  }

  function setBayPlan(plan: BayPlan): void {
    bayPlan.value = plan
  }

  function closeBayViewer(): void {
    bayViewerVesselId.value = null
    bayViewData.value = null
    cranePlanData.value = null
    craneWorkData.value = []
  }

  function setBayViewerBay(bay: number): void {
    bayViewerBay.value = bay
  }

  /** Truck bookings panel, opened from the gatehouse; the view is kept for the run like the bay viewer's. */
  const gatehouseOpen = ref(false)
  const gateView = ref<GateView>('overview')
  /** Which trucks the panel's list shows; all of them again when it opens anew. */
  const gateFilter = ref<GateFilter>({ ...ALL_TRUCKS })
  const gateBook = shallowRef<GateBook | null>(null)
  let gateBusy = false

  /** Re-read the bookings, as they stand at the 3D display time (the panel calls this at a low rate while open). */
  async function refreshGatehouse(): Promise<void> {
    const c = controller
    if (!gatehouseOpen.value || !c?.model || gateBusy) return
    gateBusy = true
    try {
      const data = await c.query<GateBookData>('gateBook')
      if (gatehouseOpen.value) gateBook.value = markRaw(buildGateBook(data, c.displayTime))
    } catch {
      // the scenario was replaced meanwhile: the next refresh shows the new state
    } finally {
      gateBusy = false
    }
  }

  async function openGatehouse(): Promise<void> {
    if (!controller?.model?.landside) return
    gatehouseOpen.value = true
    await refreshGatehouse()
  }

  function closeGatehouse(): void {
    gatehouseOpen.value = false
    gateFilter.value = { ...ALL_TRUCKS }
    gateBook.value = null
  }

  function setGateView(view: GateView): void {
    gateView.value = view
  }

  /** Colour by (#130): the mode of the 3D boxes (the bay viewer has its own, `bayColourBy`); the ROB display (#168, show, grey or hide) for the remain-on-board boxes in both. Both remembered (a per-viewer convenience). */
  const colourBySettings = loadColourBySettings(browserStorage())
  const colourBy = ref<ColourBy>(colourBySettings.mode)
  const robDisplay = ref<RobDisplay>(colourBySettings.robDisplay)

  function setColourBy(mode: ColourBy): void {
    colourBy.value = mode
    saveColourBySettings(browserStorage(), { mode, robDisplay: robDisplay.value })
  }

  /** The bay viewer's own Colour by: picking one there leaves the 3D view as it is, and the other way round. Back to State at a run start. */
  const bayColourBy = ref<ColourBy>('default')

  function setBayColourBy(mode: ColourBy): void {
    bayColourBy.value = mode
  }

  function setRobDisplay(display: RobDisplay): void {
    robDisplay.value = display
    saveColourBySettings(browserStorage(), { mode: colourBy.value, robDisplay: display })
  }

  /** The Colour by popup is open (#169: the shared Esc closes it, so its state lives here). */
  const colourByOpen = ref(false)
  /** The Run to popup is open (#169: the shared Esc closes it, so its state lives here). */
  const runToOpen = ref(false)

  function setColourByOpen(open: boolean): void {
    colourByOpen.value = open
  }

  function setRunToOpen(open: boolean): void {
    runToOpen.value = open
  }

  /** Sound effects (TT-21): the shared effects gain (master volume times effects level, 0 while muted; `stores/audio.ts`) scales all playback. */
  const audio = useAudioStore()
  const previewingSound = ref(false)
  const sceneGain = () => previewingSound.value ? 0 : audio.sfxGain
  const enabledSamples = ref(readSamples(browserStorage()))
  const enabled = (sample: Sample) => enabledSamples.value.includes(sample)
  const sounds = markRaw(new SoundPlayer(sceneGain, enabled))
  watch(enabledSamples, (samples) => {
    saveSamples(browserStorage(), samples)
    sounds.applyGain()
  }, { deep: true })
  /** Positional sound (#125): looping voices placed by the sound mixer, through the same effects gain. */
  const positional = markRaw(new PositionalSound(sceneGain, { enabled }))
  watch(
    sceneGain,
    () => {
      sounds.applyGain()
      positional.applyGain()
    },
  )
  /** Keep the sun daylight all day. On at every run launch (#171); a toggle lasts for that run only. */
  const lockDaylight = ref(true)
  /** Sound on entry: the release of the sim's unmute hold while inside, or null when not inside. */
  let releaseSoundOn: (() => void) | null = null
  const banner = ref<TwinBanner | null>(null)
  const cues = markRaw(new CuePlanner())
  let bannerTimer: ReturnType<typeof setTimeout> | null = null
  let bannerId = 0

  /** Saves and rewind (TT-17). */
  const savesOpen = ref(false)
  const saves = shallowRef<SaveMeta[]>([])
  /** IndexedDB state: unknown until first opened; `unavailable` means file export/import only. */
  const storage = ref<'unknown' | 'ok' | 'unavailable'>('unknown')
  const savesMessage = ref<{ kind: 'info' | 'error'; text: string } | null>(null)
  /** A snapshot from another engine version waits here for the user's choice: restart from its config, or cancel. */
  const versionPrompt = shallowRef<{ name: string; savedEngineVersion: string; currentEngineVersion: string; config: ScenarioConfig; seed: number } | null>(null)
  /** Automatic rewind points of the current timeline; the interval (sim-minutes) applies from the next load, reset or rewind. */
  const rewindPoints = shallowRef<Checkpoint[]>([])
  const rewindIntervalMin = ref(15)
  let saveStore: Promise<SaveStore | null> | null = null
  let rewindEvents = -1

  let controller: TwinController | null = null
  let view: TwinView | null = null
  /** Camera keys currently held (TT-R03) and whether Shift is down; read by the scene loop each frame. Not reactive on purpose. */
  const cameraKeys = { held: new Set<CameraKey>(), shift: false }
  let kpiTimer: ReturnType<typeof setInterval> | null = null
  let kpiEvents = -1
  let kpiBusy = false

  function onDelta(delta: Delta): void {
    if (delta.events.length === 0) return
    cues.ingest(delta.events)
    const list = recentEvents.value
    list.push(...delta.events)
    if (list.length > RECENT_EVENTS_CAP) list.splice(0, list.length - RECENT_EVENTS_CAP)
    triggerRef(recentEvents)
  }

  function ctl(): TwinController {
    controller ??= markRaw(new TwinController(onDelta))
    return controller
  }

  function showBanner(kind: TwinBanner['kind'], vesselId: string | undefined): void {
    const name = config.value?.vessels.find((v) => v.id === vesselId)?.name ?? ''
    banner.value = { id: ++bannerId, kind, vesselName: name }
    if (bannerTimer) clearTimeout(bannerTimer)
    bannerTimer = setTimeout(() => {
      banner.value = null
    }, 3500)
  }

  /** Cues the display clock has reached: banners always, sounds scaled by the shared volume (silent when muted). */
  function releaseCues(displayT: number, playSpeed: number, flatOut: boolean): void {
    const due = cues.drain(displayT, playSpeed)
    // paused, a speed change alone must not sound it; flat out, she may still be on her way in when the run stops
    if (!flatOut && !paused.value && controller?.model) due.push(...cues.arrivals(controller.model.berthings(displayT), displayT, playSpeed))
    for (const c of due) {
      if (c.banner === 'departure') showBanner('departure', c.vesselId)
      if (!flatOut) sounds.play(c, playSpeed, performance.now())
    }
  }

  /** Sets the daylight lock without a toast (dev API: `tt:looks` photographs dusk and night). */
  function setLockDaylight(on: boolean): void {
    lockDaylight.value = on
  }

  function toggleLockDaylight(): void {
    lockDaylight.value = !lockDaylight.value
    showToast(lockDaylight.value ? 'twin.toast.daylightLocked' : 'twin.toast.daylightFollows')
  }

  /**
   * Entering Terminal Twin turns the sound on for the visit, like Yardshift and Lock and Load (`holdSoundMuted(false)`):
   * it plays even after the home page's default mute or a stored mute, without writing the stored mute or moving the
   * sliders. A mute the player chooses inside ends the hold and is kept; leaving releases the hold.
   */
  function enterSim(): void {
    if (releaseSoundOn) return
    releaseSoundOn = audio.holdSoundMuted(false)
  }

  /** Leaving releases the hold: the stored choice (or the next page's own hold) decides again. */
  function leaveSim(): void {
    releaseSoundOn?.()
    releaseSoundOn = null
  }

  /** Copy the controller's playback state into reactive refs (once per frame and after actions). */
  function sync(): void {
    if (!controller) return
    displayTime.value = controller.displayTime
    if (followNextPending.value) resolveFollowNext()
    speed.value = controller.speed
    achievedSpeed.value = controller.achievedSpeed
    paused.value = controller.paused
    busy.value = controller.busy
    if (info.value !== controller.info) info.value = controller.info
    releaseCues(controller.displayTime, controller.speed, controller.busy)
    if (breakHit.value !== controller.breakHit) {
      breakHit.value = controller.breakHit
      if (controller.breakHit) {
        inspectorOpen.value = true
        void inspectEvent(controller.breakHit.event.id)
      }
    }
    // the ended run is frozen: the display stays at its end
    if (runEnded.value && !controller.paused) {
      controller.pause()
      paused.value = true
    }
  }

  /** Fetch the headline KPIs (and, once the run has ended, the final report data). */
  async function refreshKpis(): Promise<void> {
    const c = controller
    if (!c || kpiBusy || !c.info) return
    kpiBusy = true
    try {
      const eventsAt = c.info.eventsTotal
      kpi.value = markRaw(await c.query<KpiHeadlineState>('kpiHeadline'))
      kpiEvents = eventsAt
      if (c.info.status !== 'ready' && finalReport.value?.eventLogHash !== c.info.eventLogHash) {
        const [kpis, series, planAccuracy, trucks] = await Promise.all([c.query<KpiReport>('kpis'), c.query<KpiSeriesReport>('kpiSeries'), c.query<PlanAccuracy[]>('planAccuracy'), c.query<TruckState[]>('trucks')])
        finalReport.value = markRaw({ ...kpi.value, kpis, series, planAccuracy, trucksLeaving: trucksLeaving(trucks), eventLogHash: c.info.eventLogHash, run: markRaw(figuresOfRun(choice.value, c.info, kpis, kpi.value.headline)) })
      }
    } catch {
      // the scenario was replaced meanwhile: the next poll catches up
    } finally {
      kpiBusy = false
      sync()
    }
  }

  function startKpiPolling(): void {
    if (kpiTimer) return
    kpiTimer = setInterval(() => {
      const c = controller
      if (!c || c.busy || !c.info) return
      if (c.info.eventsTotal !== kpiEvents) void refreshKpis()
      if (c.info.eventsTotal !== rewindEvents) void refreshRewind()
    }, KPI_POLL_MS)
  }

  function resetKpis(): void {
    kpi.value = null
    finalReport.value = null
    reportOpen.value = true
    kpiEvents = -1
  }

  /** Download the KPI report or the event log (JSON or CSV), built by the engine in the worker. */
  async function exportRun(kind: ExportKind): Promise<string> {
    const text = await ctl().passthrough<string>({ op: 'export', kind })
    return text
  }

  /** The longest waits of boxes over the whole run, worked out by the worker when the final report asks (#642). */
  function longestWaits(): Promise<BoxWait[]> {
    return ctl().query<BoxWait[]>('longestWaits')
  }

  /** A quay crane's wait for an export box as it looks now on screen (#654): by one of its events, or a crane's latest one. */
  function craneBoxWait(of: BoxWaitRef): Promise<CraneBoxWait | null> {
    return ctl().query<CraneBoxWait | null>('craneBoxWait', boxWaitId(of), displayTime.value)
  }

  async function downloadExport(kind: ExportKind): Promise<void> {
    try {
      const text = await exportRun(kind)
      const file = EXPORT_FILES[kind]
      const blob = new Blob([text], { type: file.mime })
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = exportFileName(choice.value.name, choice.value.seed, file.suffix, choice.value.edited)
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    } catch (err) {
      showToast('report.exportFailed', { error: err instanceof Error ? err.message : String(err) })
    }
  }

  async function run<T>(action: () => Promise<T>): Promise<T> {
    error.value = null
    try {
      return await action()
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
      throw err
    } finally {
      sync()
    }
  }

  async function startScenario(next: ScenarioChoice, options: { autoplay?: boolean } = {}): Promise<void> {
    const base = composeScenario(next.base?.name === next.name ? next.base : resolveScenario(next.name), next)
    const runConfig = runConfigFor(base, next.startDateTime, display.value)
    await launch(runConfig, next, (c) => c.load(runConfig, next.seed, strictChecks.value), options)
  }

  /** Start a run from a ready config: validate, load through `load`, and reset the run's UI state. */
  async function launch(runConfig: ScenarioConfig, next: ScenarioChoice, load: (c: TwinController) => Promise<unknown>, options: { autoplay?: boolean } = {}): Promise<void> {
    choice.value = { ...next }
    loading.value = true
    try {
      await run(async () => {
        // impossible configurations never reach the engine
        const { errors } = validateScenario(runConfig)
        if (errors.length > 0) throw new ScenarioValidationError(errors)
        const c = ctl()
        await c.setCheckpointInterval(rewindIntervalMin.value * 60)
        return load(c)
      })
      config.value = markRaw(runConfig)
      runCount.value++
      recentEvents.value = markRaw([])
      resetKpis()
      rewindPoints.value = []
      rewindEvents = -1
      selectedId.value = null
      entityView.value = null
      closeBayViewer()
      closeGatehouse()
      gateView.value = 'overview'
      bayPlan.value = 'discharge'
      bayViewMode.value = 'bays'
      bayColourBy.value = 'default'
      clearInspectedEvent()
      clearTapped()
      following.value = false
      followNextPending.value = false
      hasScenario.value = true
      cues.reset()
      sounds.reset()
      banner.value = null
      lockDaylight.value = true
      hasShcs.value = (runConfig.shcs?.length ?? 0) > 0
      phase.value = 'running'
      if (options.autoplay ?? true) ctl().play()
      startKpiPolling()
      void refreshKpis()
      void refreshRewind()
    } finally {
      loading.value = false
      sync()
    }
  }

  async function reset(): Promise<void> {
    await run(() => ctl().reset())
    runCount.value++
    lockDaylight.value = true
    bayPlan.value = 'discharge'
    bayViewMode.value = 'bays'
    bayColourBy.value = 'default'
    cues.reset()
    sounds.reset()
    banner.value = null
    recentEvents.value = markRaw([])
    resetKpis()
    rewindPoints.value = []
    rewindEvents = -1
    void refreshKpis()
    clearInspectedEvent()
    clearTapped()
    void refreshEntity()
  }

  function newScenario(): void {
    ctl().pause()
    phase.value = 'setup'
    sync()
  }

  function cancelSetup(): void {
    if (hasScenario.value) phase.value = 'running'
  }

  function setSpeed(s: number): void {
    if (runEnded.value) return
    ctl().setSpeed(s)
    sync()
  }

  function togglePause(): void {
    if (runEnded.value) return
    const c = ctl()
    if (c.paused) c.play()
    else c.pause()
    sync()
  }

  function runTo(time: number) {
    if (runEnded.value) return Promise.resolve(null)
    return run(() => ctl().runTo(time).then((r) => (void refreshKpis(), r)))
  }

  function runToNextDeparture() {
    if (runEnded.value) return Promise.resolve(null)
    return run(() => ctl().runToNextDeparture().then((r) => (void refreshKpis(), r)))
  }

  /** Run to the next event of a kind (#643): stops paused with the event in the inspector, or says what came first. */
  async function runToNextEvent(event: RunToEvent): Promise<void> {
    if (runEnded.value) return
    const c = ctl()
    const found = await run(() => c.runToEvent(RUN_TO_EVENTS[event]))
    void refreshKpis()
    if (found) return inspectEvent(found.id)
    showToast(c.breakHit ? 'runTo.breakpointFirst' : 'runTo.notReached', { event: t(`runTo.event.${event}`) }, NOT_REACHED_TOAST_MS)
  }

  function setOverlays(next: Partial<OverlayState>): OverlayState {
    overlays.value = { ...overlays.value, ...next }
    return { ...overlays.value }
  }

  /** A finger tapped something in the 3D view: only name it, so a stray touch opens nothing. */
  function showTapped(picked: Picked): void {
    clearTapped()
    tapped.value = picked
    tapTimer = setTimeout(clearTapped, TAP_LABEL_MS)
  }

  function clearTapped(): void {
    if (tapTimer) clearTimeout(tapTimer)
    tapTimer = null
    tapped.value = null
    tappedAt.value = null
  }

  /** Where the tapped thing is on the canvas now (the scene loop, each frame), or null while it is off screen. */
  function placeTapped(at: { x: number; y: number } | null): void {
    tappedAt.value = at
  }

  /** The label was tapped: open what a click opens, without an event looked at earlier above it. */
  function openTapped(): void {
    const picked = tapped.value
    if (!picked) return
    clearInspectedEvent()
    openPicked(picked)
  }

  /** What a click in the 3D view opens: the inspector, and for a vessel the bay viewer too; the gatehouse opens its bookings. */
  function openPicked({ id, gatehouse }: Picked): void {
    select(id)
    if (gatehouse) void openGatehouse()
    if (id && controller?.model?.vesselIds.includes(id)) void openBayViewer(id) // spec #106, #115
  }

  function select(id: string | null): void {
    clearTapped()
    selectedId.value = id
    followNextPending.value = false
    if (!id) {
      following.value = false
      entityView.value = null
      return
    }
    inspectorOpen.value = true
    void refreshEntity()
  }

  /** Re-read the selected entity from the engine (the inspector calls this a few times per second). */
  async function refreshEntity(): Promise<void> {
    const id = selectedId.value
    const c = controller
    if (!id || !c?.model) {
      entityView.value = null
      return
    }
    const kind = entityKind(c.model, id)
    if (!kind) {
      entityView.value = null
      return
    }
    try {
      const state = await c.query(entityQueryKind(kind), id)
      const def = EQUIPMENT_KINDS.find((d) => d.kind === kind)
      const extras: EntityExtras = (await def?.loadExtras?.(state, (q, qid) => c.query(q, qid))) ?? {}
      if (kind === 'container') {
        // transit status is derived from the carriers' state; trucks matter only while the box is on one
        const onTruck = (state as ContainerState).custody.kind === 'truck'
        const [vessels, trucks] = await Promise.all([c.query<VesselState[]>('vessels'), onTruck ? c.query<TruckState[]>('trucks') : Promise.resolve([] as TruckState[])])
        extras.transit = transitWorldOf(vessels, trucks)
      }
      if (selectedId.value === id) entityView.value = markRaw(describeEntity(kind, state, { ...extras, now: displayTime.value, boomWorkingDeg: stsBoom(c.model.config).workingDeg }))
    } catch {
      // The scenario was replaced meanwhile; the next refresh shows the new state.
    }
  }

  /** Inspect an event: payload, decision request/reply and the cause chain back to the root. */
  async function inspectEvent(eventId: number): Promise<void> {
    const seq = ++inspectSeq
    const current = inspectedEvent.value
    const inChain = current?.chain.findIndex((e) => e.id === eventId) ?? -1
    if (current && inChain >= 0) {
      inspectedEvent.value = { chain: current.chain, index: inChain }
      inspectorOpen.value = true
      return
    }
    const chain = await ctl().passthrough<EngineEvent[]>({ op: 'why', eventId })
    if (seq !== inspectSeq) return // closed, or another event asked for, meanwhile
    inspectedEvent.value = markRaw({ chain: chain.map(describeEvent), index: 0 })
    inspectorOpen.value = true
  }

  function clearInspectedEvent(): void {
    inspectSeq++
    inspectedEvent.value = null
  }

  async function addBreakpoint(kind: BreakpointKind, text: string): Promise<boolean> {
    const parsed = parseBreakpointInput(kind, text)
    if (!parsed) return false
    breakpoints.value = [...breakpoints.value, { id: nextBreakpointId++, ...parsed }]
    await ctl().setBreakpoints(breakpoints.value)
    return true
  }

  async function removeBreakpoint(id: number): Promise<void> {
    breakpoints.value = breakpoints.value.filter((b) => b.id !== id)
    await ctl().setBreakpoints(breakpoints.value)
  }

  async function clearBreakpoints(): Promise<void> {
    breakpoints.value = []
    await ctl().setBreakpoints([])
  }

  /** Resume after a breakpoint (or play when paused). */
  function resume(): void {
    ctl().play()
    sync()
  }

  function toggleFeed(): void {
    feedOpen.value = !feedOpen.value
  }

  function closeInspector(): void {
    inspectorOpen.value = false
    clearInspectedEvent() // or it would be back, out of date, the next time the inspector opens
  }

  function toggleInspector(): void {
    if (inspectorOpen.value) closeInspector()
    else inspectorOpen.value = true
  }

  /** What a ship is called on screen: her name, or the id of one without. */
  function vesselName(id: string): string {
    return config.value?.vessels.find((v) => v.id === id)?.name || id
  }

  // ---- Saves and rewind (TT-17) ----

  function savesError(err: unknown): void {
    if (err instanceof SaveFormatError) savesMessage.value = { kind: 'error', text: t(err.key, err.params) }
    else if (err instanceof StorageUnavailableError) savesMessage.value = { kind: 'error', text: t('saves.storageUnavailable') }
    else savesMessage.value = { kind: 'error', text: t('saves.failed', { error: err instanceof Error ? err.message : String(err) }) }
  }

  function savesInfo(key: MessageKey, params?: MessageParams): void {
    savesMessage.value = { kind: 'info', text: t(key, params) }
  }

  /** The IndexedDB store, opened once; null where it is unavailable (the UI then says so). */
  function openStore(): Promise<SaveStore | null> {
    saveStore ??= openSaveStore().then(
      (s) => {
        storage.value = 'ok'
        return s
      },
      () => {
        storage.value = 'unavailable'
        return null
      },
    )
    return saveStore
  }

  async function refreshSaves(): Promise<void> {
    const s = await openStore()
    if (!s) return
    try {
      saves.value = markRaw(await s.list())
    } catch (err) {
      savesError(err)
    }
  }

  async function openSaves(): Promise<void> {
    savesOpen.value = true
    savesMessage.value = null
    versionPrompt.value = null
    await refreshSaves()
  }

  function closeSaves(): void {
    savesOpen.value = false
  }

  async function refreshRewind(): Promise<void> {
    const c = controller
    if (!c?.info) return
    const at = c.info.eventsTotal
    try {
      rewindPoints.value = markRaw(await c.query<Checkpoint[]>('checkpoints'))
      rewindEvents = at
    } catch {
      // the scenario was replaced meanwhile: the next poll catches up
    }
  }

  function defaultSaveName(type: SaveType): string {
    const { name, seed, startDateTime, edited } = choice.value
    return plainSaveName(name, seed, type === 'snapshot' ? fmt.value.clock(startDateTime, displayTime.value).elapsed : undefined, edited)
  }

  /** The save document of the current run: its config, or the engine's full snapshot. */
  async function buildSave(type: SaveType, name?: string): Promise<SaveFile> {
    const c = controller
    const cfg = config.value
    if (!c?.model || !cfg) throw new Error('No scenario loaded')
    const label = name?.trim() || defaultSaveName(type)
    if (type === 'config') return makeConfigSave(label, cfg, c.model.seed)
    const snapshot = await c.passthrough<SimSnapshot>({ op: 'snapshot' })
    return makeSnapshotSave(label, { ...snapshot, config: cfg }, new Date())
  }

  /** Save the current run to the browser's IndexedDB list. Null (with a message) where storage is unavailable. */
  async function saveToBrowser(type: SaveType, name?: string): Promise<SaveMeta | null> {
    savesMessage.value = null
    try {
      const file = await buildSave(type, name)
      const s = await openStore()
      if (!s) {
        savesMessage.value = { kind: 'error', text: t('saves.storageUnavailable') }
        return null
      }
      const meta = await s.put(file)
      await refreshSaves()
      savesInfo('saves.saved', { name: meta.name })
      return meta
    } catch (err) {
      savesError(err)
      return null
    }
  }

  function download(file: SaveFile): void {
    const blob = new Blob([JSON.stringify(file)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = saveFileName(file)
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }

  /** Download the current run as a JSON file (works without IndexedDB). */
  async function exportToFile(type: SaveType, name?: string): Promise<void> {
    savesMessage.value = null
    try {
      const file = await buildSave(type, name)
      download(file)
      savesInfo('saves.exported', { name: file.name })
    } catch (err) {
      savesError(err)
    }
  }

  async function exportSaved(id: string): Promise<void> {
    try {
      const file = await (await openStore())?.get(id)
      if (file) download(file)
    } catch (err) {
      savesError(err)
    }
  }

  async function deleteSaved(id: string): Promise<void> {
    try {
      await (await openStore())?.remove(id)
      await refreshSaves()
    } catch (err) {
      savesError(err)
    }
  }

  /** Make a save's locale and units the UI's. */
  function adoptDisplay(cfg: ScenarioConfig): ScenarioConfig {
    if (cfg.display) {
      display.value = { ...cfg.display }
      saveDisplaySettings(browserStorage(), display.value)
      return cfg
    }
    return { ...cfg, display: { ...display.value } }
  }

  /** Start a run from a config and seed (paused at t = 0). */
  async function startFromConfig(cfg: ScenarioConfig, seed: number): Promise<void> {
    const runConfig = adoptDisplay(JSON.parse(JSON.stringify(cfg)) as ScenarioConfig)
    await launch(runConfig, { name: runConfig.name, fromFile: true, base: markRaw(runConfig), seed, startDateTime: runConfig.startDateTime }, (c) => c.load(runConfig, seed, strictChecks.value), { autoplay: false })
  }

  /** Apply a parsed save: start the config, resume the snapshot, or (other engine version) ask first. */
  async function applySave(file: SaveFile): Promise<'loaded' | 'version-mismatch'> {
    const plan = planLoad(file)
    versionPrompt.value = null
    if (plan.action === 'config') {
      await startFromConfig(plan.config, plan.seed)
      savesInfo('saves.loadedConfig', { name: file.name })
      return 'loaded'
    }
    if (plan.action === 'snapshot-mismatch') {
      versionPrompt.value = { name: file.name, savedEngineVersion: plan.savedEngineVersion, currentEngineVersion: plan.currentEngineVersion, config: plan.config, seed: plan.seed }
      return 'version-mismatch'
    }
    const snap = plan.snapshot
    const runConfig = adoptDisplay(JSON.parse(JSON.stringify(snap.config)) as ScenarioConfig)
    await launch(runConfig, { name: runConfig.name, fromFile: true, base: markRaw(runConfig), seed: snap.seed, startDateTime: runConfig.startDateTime }, (c) => c.restore({ ...snap, config: runConfig }, strictChecks.value), { autoplay: false })
    savesInfo('saves.loadedSnapshot', { name: file.name })
    return 'loaded'
  }

  async function guarded<T>(action: () => Promise<T>): Promise<T | null> {
    savesMessage.value = null
    try {
      return await action()
    } catch (err) {
      savesError(err)
      return null
    }
  }

  async function loadSaved(id: string): Promise<'loaded' | 'version-mismatch' | null> {
    return guarded(async () => {
      const file = await (await openStore())?.get(id)
      if (!file) throw new Error('Save not found')
      return applySave(file)
    })
  }

  /** Load a save from the text of a file the user picked (or the dev API passes). */
  async function importSaveText(text: string): Promise<'loaded' | 'version-mismatch' | null> {
    return guarded(() => applySave(parseSaveFile(text)))
  }

  /** After a version-mismatch warning: start the snapshot's embedded config from t = 0 instead. */
  async function restartFromEmbeddedConfig(): Promise<void> {
    const p = versionPrompt.value
    if (!p) return
    versionPrompt.value = null
    await guarded(async () => {
      await startFromConfig(p.config, p.seed)
      savesInfo('saves.restarted', { name: p.name })
    })
  }

  function dismissVersionPrompt(): void {
    versionPrompt.value = null
  }

  /** Jump back to a rewind point (paused there); running on reproduces the original run. */
  async function rewindTo(index: number): Promise<boolean> {
    const point = rewindPoints.value[index]
    const c = controller
    if (!point || !c) return false
    const matched = await run(() => c.rewind(point))
    recentEvents.value = markRaw([])
    cues.reset()
    banner.value = null
    resetKpis()
    rewindEvents = -1
    clearInspectedEvent()
    clearTapped()
    void refreshKpis()
    void refreshRewind()
    void refreshEntity()
    return matched
  }

  /** Rewind interval in sim-minutes (applies from the next load, reset or rewind). */
  async function setRewindInterval(minutes: number): Promise<void> {
    if (!(minutes > 0)) return
    rewindIntervalMin.value = minutes
    await controller?.setCheckpointInterval(minutes * 60)
  }

  /** Change locale and/or units: applies live, is remembered, and is stored with the scenario config. */
  function setDisplay(next: Partial<DisplaySettings>): void {
    display.value = { ...display.value, ...next }
    saveDisplaySettings(browserStorage(), display.value)
    if (config.value) config.value = markRaw({ ...config.value, display: { ...display.value } })
  }

  function pause(): void {
    ctl().pause()
    sync()
  }

  /** Single-step to the next engine event (pauses). */
  async function step() {
    if (runEnded.value) return null
    const ev = await run(() => ctl().step())
    void refreshKpis()
    if (ev) void inspectEvent(ev.id)
    return ev
  }

  function showToast(key: MessageKey, params?: MessageParams, ms = TOAST_MS): void {
    const id = (toast.value?.id ?? 0) + 1
    toast.value = { id, text: t(key, params) }
    if (toastTimer) clearTimeout(toastTimer)
    if (bannerTimer) clearTimeout(bannerTimer)
    banner.value = null
    toastTimer = setTimeout(() => {
      if (toast.value?.id === id) toast.value = null
    }, ms)
  }

  function toggleFollow(): void {
    followNextPending.value = false
    if (following.value) {
      following.value = false
      showToast('twin.toast.followOff')
    } else if (selectedId.value) {
      following.value = true
      showToast('twin.toast.followOn', { id: selectedId.value })
    } else {
      showToast('twin.toast.followNothing')
    }
  }

  /** Select and follow the truck at `followNextFrom` or later, if the engine already knows one. */
  function resolveFollowNext(): string | null {
    const next = controller?.model?.nextTruckArrival(followNextFrom)
    if (!next) return null
    select(next.id) // clears the pending flag
    following.value = true
    view?.cameraTo('gate') // the follow camera takes over once the truck is at the gate
    showToast('twin.toast.followNext', { id: next.id })
    return next.id
  }

  /**
   * "Follow next truck" (button, N, dev API): select the next truck to arrive at or after the display time and follow it
   * through the gate, its stall and out. Returns its id, or null when none is known yet (the request stays pending and
   * resolves as the engine runs on) or no truck can come (`hasRoadTrucks`).
   */
  function followNextTruck(): string | null {
    const c = controller
    if (!c?.model) return null
    if (!hasRoadTrucks(c.model.config)) {
      showToast('followNext.unavailable')
      return null
    }
    followNextFrom = c.displayTime
    followNextPending.value = true
    const id = resolveFollowNext()
    if (!id) showToast('followNext.waiting')
    return id
  }

  function toggleOverlays(): void {
    overlaysVisible.value = !overlaysVisible.value
    showToast(overlaysVisible.value ? 'twin.toast.overlaysOn' : 'twin.toast.overlaysOff')
  }

  function setHelpOpen(open: boolean): void {
    helpOpen.value = open
  }

  function setGuideOpen(open: boolean, section: GuideSection | null = null): void {
    guideSection.value = section
    guideOpen.value = open
    if (open) helpOpen.value = false
  }

  /** A camera key was pressed: the user steers by hand now, so follow mode (and a pending follow-next-truck) ends. */
  function releaseFollow(): void {
    followNextPending.value = false
    if (following.value) {
      following.value = false
      showToast('twin.toast.followOff')
    }
  }

  /** Frame a view preset (shortcut, button, dev API). Stops following, since the preset sets the camera itself. */
  function setViewPreset(preset: ViewPresetName): boolean {
    if (!view) return false
    const ok = view.viewPreset(preset)
    if (!ok) {
      showToast('view.unavailable')
      return false
    }
    following.value = false
    followNextPending.value = false
    return true
  }

  function attachView(v: TwinView | null): void {
    view = v ? markRaw(v) : null
  }

  function dispose(): void {
    if (kpiTimer) clearInterval(kpiTimer)
    kpiTimer = null
    resetKpis()
    controller?.dispose()
    controller = null
    if (toastTimer) clearTimeout(toastTimer)
    toast.value = null
    config.value = null
    guideOpen.value = false
    savesOpen.value = false
    colourByOpen.value = false
    runToOpen.value = false
    breakpoints.value = []
    breakHit.value = null
    clearInspectedEvent()
    clearTapped()
    entityView.value = null
    closeBayViewer()
    closeGatehouse()
    hasScenario.value = false
    phase.value = 'setup'
    info.value = null
  }

  return {
    phase,
    runCount,
    choice,
    keptEdits,
    hasScenario,
    hasShcs,
    loading,
    displayTime,
    speed,
    achievedSpeed,
    paused,
    busy,
    info,
    error,
    selectedId,
    recentEvents,
    breakpoints,
    breakHit,
    feedOpen,
    inspectorOpen,
    feedFilter,
    inspectedEvent,
    tapped,
    tappedAt,
    entityView,
    refreshEntity,
    gatehouseOpen,
    gateView,
    gateFilter,
    gateBook,
    refreshGatehouse,
    openGatehouse,
    closeGatehouse,
    setGateView,
    bayViewerVesselId,
    bayViewerBay,
    bayPlan,
    bayViewMode,
    cranePlanData,
    craneWorkData,
    setBayViewMode,
    showBayFromPlan,
    setBayPlan,
    colourBy,
    robDisplay,
    setColourBy,
    bayColourBy,
    setBayColourBy,
    setRobDisplay,
    colourByOpen,
    setColourByOpen,
    runToOpen,
    setRunToOpen,
    bayViewData,
    openBayViewer,
    closeBayViewer,
    refreshBayView,
    setBayViewerBay,
    inspectEvent,
    showTapped,
    placeTapped,
    openTapped,
    openPicked,
    addBreakpoint,
    removeBreakpoint,
    clearBreakpoints,
    resume,
    toggleFeed,
    toggleInspector,
    vesselName,
    overlays,
    setOverlays,
    display,
    fmt,
    config,
    locations,
    containerSizeOf,
    following,
    followNextPending,
    followNextTruck,
    overlaysVisible,
    dashboardGroup,
    dashboardBucketing,
    dashboardRendered,
    helpOpen,
    guideOpen,
    guideSection,
    previewingSound,
    enabledSamples,
    sounds,
    positional,
    lockDaylight,
    setLockDaylight,
    toggleLockDaylight,
    enterSim,
    leaveSim,
    banner,
    toast,
    kpi,
    finalReport,
    longestWaits,
    craneBoxWait,
    baseline,
    setBaseline,
    reportOpen,
    runEnded,
    refreshKpis,
    exportRun,
    downloadExport,
    controller: () => controller,
    view: () => view,
    sync,
    startScenario,
    reset,
    newScenario,
    cancelSetup,
    setSpeed,
    togglePause,
    runTo,
    runToNextDeparture,
    runToNextEvent,
    select,
    setDisplay,
    strictChecks,
    setStrictChecks,
    savesOpen,
    saves,
    storage,
    savesMessage,
    versionPrompt,
    rewindPoints,
    rewindIntervalMin,
    openSaves,
    closeSaves,
    refreshSaves,
    refreshRewind,
    buildSave,
    saveToBrowser,
    exportToFile,
    exportSaved,
    deleteSaved,
    loadSaved,
    importSaveText,
    restartFromEmbeddedConfig,
    dismissVersionPrompt,
    rewindTo,
    setRewindInterval,
    pause,
    step,
    toggleFollow,
    releaseFollow,
    cameraKeys,
    toggleOverlays,
    setHelpOpen,
    setGuideOpen,
    setViewPreset,
    attachView,
    dispose,
  }
})
