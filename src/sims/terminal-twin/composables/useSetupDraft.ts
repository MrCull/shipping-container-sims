/**
 * The setup dialog's draft: everything the user edits before a run starts, loaded from the chosen
 * scenario and the store's last choice. The dialog shell creates it once and provides it; each
 * section component (`components/setup/Setup*Section.vue`) injects it and edits its own part.
 * Readouts and validation messages live next to the sections (`components/setup/*Validation.ts`).
 */
import { computed, inject, provide, reactive, ref, watch, type InjectionKey } from 'vue'
import { randomSeed, resolveScenario, scenarioCatalogue, useTwinStore } from '../store/twinStore'
import { fromLocalInputValue, toLocalInputValue } from '../modules/time'
import { BLOCK_ROWS, hatchEnabled, validateScenario, type DecisionsConfig, type ScenarioCheck } from '../engine'
import { settingsChanges, type SetupFields } from '../modules/settingsChanges'
import type { ParamTexts } from '../modules/strategyTuning'
import { startDateOf } from '../modules/startDate'
import { DEFAULT_ASC_KINEMATICS, DEFAULT_SHC_KINEMATICS, DEFAULT_STS_KINEMATICS, type YardSetup } from '../scenario/builder'
import { composeScenario, type ScenarioEdits } from '../scenario/compose'
import { applyOverrides, type ScenarioOverrides } from '../scenario/overrides'
import { mayStack, railWithShuttles, trainChoices, trainsCanCome, trainSetupOf } from '../scenario/railSetup'
import { peakTrucksPerHour } from '../scenario/validate'
import { DEFAULT_TRANSSHIPMENT } from '../scenario/dwell'
import { DEFAULT_WARM_UP_S, DEFAULT_YARD_TARGET_PCT, type ArrivalStow, type AscKinematics, type LoadStowage, type ScenarioConfig, type ShcKinematics, type StsKinematics, type SubsystemMode, type VesselConfig, type YardStartMode } from '../scenario/types'
import { endFieldsOf, type EndFields } from '../modules/endConditions'
import { arrivalStowOf, DEFAULT_ARRIVAL_STOW } from '../scenario/robBays'
import { DEFAULT_LOAD_STOWAGE, loadStowageOf } from '../scenario/loadBooking'

/** Plain deep copy (structuredClone cannot copy Vue reactive proxies). */
export const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T

export type BlockDraft = YardSetup['blocks'][number]
/** What "beside the gate" starts with where the scenario serves trucks at the blocks. */
const DEFAULT_HANDOVER = { places: 5, carriers: 3 }
export const DEFAULT_BLOCK: BlockDraft = { bays: 20, tiers: 5, wtpPads: 5, transferStalls: 5 }
/** Subsystem modes the dialog edits (V11-10); the rest stay as the scenario has them. */
export const MODE_ROWS = ['quay', 'berth', 'yard'] as const
export const MODES = ['real', 'instant', 'off'] as const

const M_PER_FT = 0.3048
const M_PER_MILE = 1609.344

function createSetupDraft() {
  const store = useTwinStore()
  const catalogue = scenarioCatalogue()

  const name = ref(store.choice.name)
  const seed = ref(store.choice.seed)
  const start = ref(toLocalInputValue(new Date(store.choice.startDateTime)))
  const selected = computed(() => catalogue.find((c) => c.name === name.value))

  // Editable quay, cranes and vessel table, initialised from the chosen scenario.
  const quayLengthM = ref(0)
  const stsCount = ref(0)
  const vessels = ref<VesselConfig[]>([])
  // Transshipment dwell (median, hours) and the empty pool (TT-11).
  const dwellMedianH = ref(48)
  const poolCount = ref(0)
  const poolAgeDays = ref(7)
  // STS kinematics, variation, landside and decision points (TT-15).
  const stsK = ref<StsKinematics>(copy(DEFAULT_STS_KINEMATICS))
  const moveVariationPct = ref(0)
  const driverVariabilityPct = ref(0)
  const peakTrucks = ref(0)
  const gateIn = ref(0)
  const gateOut = ref(0)
  // Where trucks are served (#577); an override only when it differs from the scenario's own.
  const trucksAt = ref<'gate' | 'blocks'>('blocks')
  const truckPlaces = ref(DEFAULT_HANDOVER.places)
  const truckShuttles = ref(DEFAULT_HANDOVER.carriers)
  // Trains (#564) come over the shuttles of the trucks beside the gate.
  const trainsPerDay = ref(0)
  const doubleStack = ref(false)
  const decisions = ref<DecisionsConfig>({})
  /** What is typed for a strategy's numbers and is not a valid one (#652): kept with the draft, never sent with it. */
  const paramTexts = ref<ParamTexts>({})
  const modes = ref<Record<(typeof MODE_ROWS)[number], SubsystemMode>>({ quay: 'real', berth: 'real', yard: 'real' })
  // Vessel planning (#447): arrival stow and load stowage; an override only when they differ from the scenario's own.
  const arrivalStow = ref<ArrivalStow>(DEFAULT_ARRIVAL_STOW)
  const loadStowage = ref<LoadStowage>(DEFAULT_LOAD_STOWAGE)
  /** Lashing teams per ship (#661); empty = as many as needed. */
  const lashingTeams = ref<number | ''>('')
  /** The scenario's ships have hatch covers, so lashing teams have work. */
  const hatchCovers = ref(true)

  function loadDraft(scenario: string, overrides: ScenarioOverrides = {}): void {
    try {
      const config = applyOverrides(resolveScenario(scenario), overrides)
      quayLengthM.value = config.quay.lengthM
      stsCount.value = config.sts.length
      vessels.value = copy(config.vessels)
      const dwell = (config.transshipment ?? DEFAULT_TRANSSHIPMENT).dwell
      const medianS = dwell.kind === 'lognormal' ? dwell.medianS : dwell.kind === 'fixed' ? dwell.s : (dwell.minS + dwell.maxS) / 2
      dwellMedianH.value = Math.round((medianS / 3600) * 10) / 10
      poolCount.value = config.emptyPool?.count ?? 0
      poolAgeDays.value = (config.emptyPool?.maxAgeS ?? 7 * 86400) / 86400
      stsK.value = copy(config.kinematics.sts)
      moveVariationPct.value = config.moveVariationPct
      driverVariabilityPct.value = config.driverVariabilityPct ?? 0
      peakTrucks.value = peakTrucksPerHour(config)
      gateIn.value = config.landside?.gate.inLanes ?? 0
      gateOut.value = config.landside?.gate.outLanes ?? 0
      const handover = config.landside?.handover
      trucksAt.value = handover ? 'gate' : 'blocks'
      truckPlaces.value = handover?.places ?? DEFAULT_HANDOVER.places
      truckShuttles.value = handover?.carriers ?? DEFAULT_HANDOVER.carriers
      const trains = trainSetupOf(config)
      trainsPerDay.value = trains.perDay
      doubleStack.value = trains.stacked
      decisions.value = copy(config.decisions ?? {})
      paramTexts.value = {}
      modes.value = { quay: config.subsystems?.quay ?? 'real', berth: config.subsystems?.berth ?? 'real', yard: config.subsystems?.yard ?? 'real' }
      arrivalStow.value = arrivalStowOf(config)
      loadStowage.value = loadStowageOf(config)
      lashingTeams.value = config.hatch?.lashingTeams ?? ''
      hatchCovers.value = hatchEnabled(config)
    } catch {
      vessels.value = []
    }
  }

  // End conditions: the scenario's own are shown; they only replace it once the user edits a field.
  const scenarioEnd = computed<EndFields>(() => {
    try {
      return endFieldsOf(resolveScenario(name.value).endConditions)
    } catch {
      return { vessels: '', hours: '', moves: '' }
    }
  })
  const endFields = ref<EndFields>({ ...scenarioEnd.value })
  const endEdited = computed(() => (Object.keys(endFields.value) as (keyof EndFields)[]).some((k) => String(endFields.value[k] ?? '') !== scenarioEnd.value[k]))

  const startDate = computed(() => fromLocalInputValue(start.value))
  /** Presets derive their layout (STS and block positions) from the counts; fixtures keep their hand-placed one. */
  const isPreset = computed(() => selected.value?.kind === 'preset')

  // SHC fleet and kinematics (scenarios with SHCs only). Edited in display units, kept in SI.
  const scenarioShcs = computed(() => {
    try {
      return resolveScenario(name.value).shcs?.length ?? 0
    } catch {
      return 0
    }
  })
  const shcCount = ref(0)
  const shcTwinCarry = ref(false)
  /** The scenario's own fleet lifts two 20s (every SHC); a mixed fleet keeps its mix unless the box is ticked. */
  const baseTwinCarry = ref(false)
  const fleetTwinCarry = (shcs: ScenarioConfig['shcs']): boolean => !!shcs?.length && shcs.every((s) => s.twinCarry === true)
  const shcK = ref<ShcKinematics>(copy(DEFAULT_SHC_KINEMATICS))
  function loadShcDefaults(previous?: ScenarioEdits['shc']): void {
    let base: ReturnType<typeof resolveScenario> | null
    try {
      base = resolveScenario(name.value)
    } catch {
      base = null
    }
    shcCount.value = previous?.count ?? base?.shcs?.length ?? 0
    baseTwinCarry.value = fleetTwinCarry(base?.shcs)
    shcTwinCarry.value = previous?.twinCarry ?? baseTwinCarry.value
    shcK.value = copy(previous?.kinematics ?? base?.kinematics.shc ?? DEFAULT_SHC_KINEMATICS)
  }

  // Yard blocks and ASC kinematics (scenarios with yard blocks only).
  const scenarioBlocks = computed(() => {
    try {
      return resolveScenario(name.value).yard?.blocks.length ?? 0
    } catch {
      return 0
    }
  })
  const yardBlocks = ref<BlockDraft[]>([])
  /** Rows a block of the chosen scenario: fixed here, as the yard crane is built for them. */
  const yardRows = ref(BLOCK_ROWS)
  const ascK = ref<AscKinematics>(copy(DEFAULT_ASC_KINEMATICS))
  /** ASCs per block; the dialog defaults to two (TTI Algeciras), the engine config to one. */
  const ascsPerBlock = ref<1 | 2>(2)
  /** Keep new boxes off active digs (#657). */
  const avoidDigs = ref(false)
  /** Yard start (TT-14): pre-filled (default), warm-up or empty; empty and warm-up need the landside (export boxes arrive by truck). */
  const startMode = ref<YardStartMode>('prefilled')
  const startTargetPct = ref(DEFAULT_YARD_TARGET_PCT)
  const startWarmUpH = ref(DEFAULT_WARM_UP_S / 3600)
  const scenarioHasLandside = computed(() => {
    try {
      return resolveScenario(name.value).landside !== undefined
    } catch {
      return false
    }
  })
  function loadYardDefaults(previous?: ScenarioEdits['yard']): void {
    let base: ReturnType<typeof resolveScenario> | null
    try {
      base = resolveScenario(name.value)
    } catch {
      base = null
    }
    yardRows.value = base?.yard?.rows ?? BLOCK_ROWS
    yardBlocks.value =
      previous?.blocks.map((b) => ({ ...b })) ??
      (base?.yard?.blocks ?? []).map((b) => ({
        bays: b.bays ?? DEFAULT_BLOCK.bays,
        tiers: b.tiers ?? DEFAULT_BLOCK.tiers,
        wtpPads: b.wtpPads,
        transferStalls: b.transferStalls ?? DEFAULT_BLOCK.transferStalls,
      }))
    ascK.value = copy(previous?.asc ?? base?.kinematics.asc ?? DEFAULT_ASC_KINEMATICS)
    ascsPerBlock.value = previous?.ascsPerBlock ?? 2
    avoidDigs.value = previous?.avoidDigs ?? base?.yard?.avoidDigs ?? false
    // a preset chooses its own start mode; the dialog's default is pre-filled
    startMode.value = previous?.start?.mode ?? base?.yardStart?.mode ?? 'prefilled'
    startTargetPct.value = previous?.start?.targetPct ?? base?.yardStart?.targetPct ?? DEFAULT_YARD_TARGET_PCT
    startWarmUpH.value = (previous?.start?.warmUpS ?? base?.yardStart?.warmUpS ?? DEFAULT_WARM_UP_S) / 3600
    if (startMode.value !== 'prefilled' && !scenarioHasLandside.value) startMode.value = 'prefilled'
  }

  const overrides = computed<ScenarioOverrides>(() => ({
    quayLengthM: quayLengthM.value,
    stsCount: stsCount.value,
    vessels: vessels.value,
    dwellMedianS: Math.round(dwellMedianH.value * 3600),
    emptyPool: { count: poolCount.value, maxAgeS: Math.round(poolAgeDays.value * 86400) },
    stsKinematics: stsK.value,
    moveVariationPct: moveVariationPct.value,
    driverVariabilityPct: driverVariabilityPct.value,
    ...(scenarioHasLandside.value
      ? { peakTrucksPerHour: peakTrucks.value, gate: { inLanes: gateIn.value, outLanes: gateOut.value } }
      : {}),
    ...handoverOverride(),
    ...trainsOverride(),
    decisions: decisions.value,
    subsystems: { ...modes.value },
    derive: isPreset.value,
    ...vesselPlanningOverrides(),
  }))
  function handoverOverride(): Pick<ScenarioOverrides, 'handover'> {
    if (!scenarioHasLandside.value) return {}
    const own = resolveScenario(name.value).landside?.handover
    if (trucksAt.value === 'blocks') return own ? { handover: null } : {}
    return own?.places === truckPlaces.value && own.carriers === truckShuttles.value ? {} : { handover: { places: truckPlaces.value, carriers: truckShuttles.value } }
  }
  /** The place the scenario stands for allows a second layer of boxes on trains. */
  const mayDoubleStack = computed(() => {
    try {
      return mayStack(resolveScenario(name.value))
    } catch {
      return false
    }
  })
  /** Trucks beside the gate, or a scenario whose own tractors run the trains' boxes (#600). */
  const mayHaveTrains = computed(() => {
    if (trucksAt.value === 'gate') return true
    try {
      const own = resolveScenario(name.value)
      return !own.landside?.handover && trainsCanCome(own)
    } catch {
      return false
    }
  })
  /** What the dialog offers: with the trucks moved beside the gate the short train comes in place of the scenario's own. */
  const trainsOffered = computed(() => {
    try {
      const own = resolveScenario(name.value)
      return trainChoices(trucksAt.value === 'gate' && !own.landside?.handover && own.rail ? railWithShuttles(own.rail) : own.rail)
    } catch {
      return trainChoices(undefined)
    }
  })
  watch(trainsOffered, (offered) => {
    if (!offered.includes(trainsPerDay.value)) trainsPerDay.value = offered[offered.length - 1]
  })
  function trainsOverride(): Pick<ScenarioOverrides, 'trains'> {
    if (!scenarioHasLandside.value || !mayHaveTrains.value) return {}
    const own = trainSetupOf(resolveScenario(name.value))
    const stacked = doubleStack.value && mayDoubleStack.value && trainsPerDay.value > 0
    return own.perDay === trainsPerDay.value && own.stacked === stacked ? {} : { trains: { perDay: trainsPerDay.value, stacked } }
  }
  /** The dialog's arrival stow, load stowage and lashing teams, only where they differ from the scenario's own (so a later default still applies). */
  function vesselPlanningOverrides(): Pick<ScenarioOverrides, 'arrivalStow' | 'loadStowage' | 'lashingTeams'> {
    let own: ScenarioConfig
    try {
      own = resolveScenario(name.value)
    } catch {
      return {}
    }
    return {
      ...(arrivalStow.value !== arrivalStowOf(own) ? { arrivalStow: arrivalStow.value } : {}),
      ...(loadStowage.value !== loadStowageOf(own) ? { loadStowage: loadStowage.value } : {}),
      ...(lashingTeams.value !== (own.hatch?.lashingTeams ?? '') ? { lashingTeams: lashingTeams.value === '' ? null : lashingTeams.value } : {}),
    }
  }
  function yardStartConfig(): NonNullable<YardSetup['start']> {
    return startMode.value === 'prefilled'
      ? { mode: 'prefilled', targetPct: startTargetPct.value }
      : startMode.value === 'warmup'
        ? { mode: 'warmup', warmUpS: Math.round(startWarmUpH.value * 3600) }
        : { mode: 'empty' }
  }
  /** Everything the dialog edits, in the shape the store starts the run with. */
  const edits = computed<ScenarioEdits>(() => ({
    overrides: copy(overrides.value),
    shc: scenarioShcs.value > 0 ? { count: shcCount.value, kinematics: copy(shcK.value), ...(shcTwinCarry.value || baseTwinCarry.value ? { twinCarry: shcTwinCarry.value } : {}) } : undefined,
    yard:
      scenarioBlocks.value > 0
        ? { blocks: copy(yardBlocks.value), asc: copy(ascK.value), ascsPerBlock: ascsPerBlock.value, avoidDigs: avoidDigs.value, start: yardStartConfig() }
        : undefined,
  }))
  /** The scenario as it would start (selected fixture/preset + the edits above): what the plan previews and the checks validate. */
  const draftConfig = computed<ScenarioConfig | null>(() => {
    try {
      return composeScenario(resolveScenario(name.value), edits.value)
    } catch {
      return null
    }
  })
  const check = computed<ScenarioCheck>(() => {
    try {
      return validateScenario(composeScenario(resolveScenario(name.value), edits.value))
    } catch (err) {
      return { errors: [{ key: 'setup.check.invalid', params: { message: err instanceof Error ? err.message : String(err) } }], warnings: [] }
    }
  })

  // Changes stay with the scenario they were made for until the page closes, so a look at another one does not lose them.
  const fields = {
    quayLengthM, stsCount, vessels, dwellMedianH, poolCount, poolAgeDays, stsK, moveVariationPct, driverVariabilityPct,
    peakTrucks, gateIn, gateOut, trucksAt, truckPlaces, truckShuttles, trainsPerDay, doubleStack, decisions, paramTexts, modes, arrivalStow,
    loadStowage, lashingTeams, endFields, shcCount, shcTwinCarry, shcK, yardBlocks, ascK, ascsPerBlock, avoidDigs, startMode, startTargetPct, startWarmUpH,
  }
  const fieldValues = (): string => JSON.stringify(Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, field.value])))
  function setFields(values: string): void {
    const parsed = JSON.parse(values) as Record<string, unknown>
    for (const [key, field] of Object.entries(fields)) (field as { value: unknown }).value = parsed[key]
  }
  /** The fields of the chosen scenario as shipped. */
  const shipped = ref('')
  const edited = computed(() => fieldValues() !== shipped.value)
  /** What those changes are, as the dialog shows them. */
  const changes = computed(() =>
    settingsChanges(JSON.parse(shipped.value) as SetupFields, JSON.parse(fieldValues()) as SetupFields, {
      fmt: store.fmt,
      imperial: imperial.value,
      speedFactor: speedFactor.value,
      accelFactor: accelFactor.value,
      hasShcs: scenarioShcs.value > 0,
      hasBlocks: scenarioBlocks.value > 0,
      hasLandside: scenarioHasLandside.value,
      hasTrains: mayHaveTrains.value,
      mayDoubleStack: mayDoubleStack.value,
      startDate: startDate.value,
    }),
  )
  /** Null for a run from a file whose scenario this version does not have. */
  const shippedSeed = computed(() => {
    try {
      return resolveScenario(name.value).seed
    } catch {
      return null
    }
  })
  const shippedStart = computed(() => startDateOf(name.value))
  /** The scenarios with changes, the chosen one included. */
  const changed = computed(() => new Set([...[...store.keptEdits.keys()].filter((n) => n !== name.value), ...(edited.value ? [name.value] : [])]))

  function loadShipped(): void {
    loadDraft(name.value)
    endFields.value = { ...scenarioEnd.value }
    loadShcDefaults()
    loadYardDefaults()
    shipped.value = fieldValues()
  }
  loadShipped()
  const { choice } = store
  if (choice.overrides || choice.shc || choice.yard || choice.endConditions) {
    // the run's own settings, over which the dialog was opened
    loadDraft(choice.name, choice.overrides)
    if (choice.endConditions) endFields.value = endFieldsOf(choice.endConditions)
    loadShcDefaults(choice.shc)
    loadYardDefaults(choice.yard)
  } else {
    const kept = store.keptEdits.get(name.value)
    if (kept) setFields(kept)
  }
  watch(name, (next, old) => {
    if (edited.value) store.keptEdits.set(old, fieldValues())
    else store.keptEdits.delete(old)
    loadShipped()
    // a date the user chose stays; the scenario's own changes with it (a planned version starts in its own year)
    if (start.value === toLocalInputValue(startDateOf(old))) start.value = toLocalInputValue(startDateOf(next))
    const kept = store.keptEdits.get(next)
    if (kept) setFields(kept)
  })
  /** Back to the chosen scenario as shipped. */
  function undoEdits(): void {
    store.keptEdits.delete(name.value)
    loadShipped()
  }

  // Display units: speeds m/s <-> km/h or mi/h; accelerations m/s² <-> m/s² or ft/s².
  const imperial = computed(() => store.display.units === 'imperial')
  const speedFactor = computed(() => (imperial.value ? 3600 / M_PER_MILE : 3.6))
  const accelFactor = computed(() => (imperial.value ? 1 / M_PER_FT : 1))

  function reroll(): void {
    seed.value = randomSeed()
  }

  return reactive({
    catalogue, name, seed, start, selected, startDate, isPreset, reroll,
    quayLengthM, stsCount, vessels, dwellMedianH, poolCount, poolAgeDays,
    stsK, moveVariationPct, driverVariabilityPct, peakTrucks, gateIn, gateOut, trucksAt, truckPlaces, truckShuttles, trainsPerDay, doubleStack, mayDoubleStack, mayHaveTrains, trainsOffered, decisions, paramTexts, modes, arrivalStow, loadStowage, lashingTeams, hatchCovers,
    endFields, endEdited,
    scenarioShcs, shcCount, shcTwinCarry, shcK,
    scenarioBlocks, yardBlocks, yardRows, ascK, ascsPerBlock, avoidDigs, startMode, startTargetPct, startWarmUpH, scenarioHasLandside,
    edits, edited, changes, shippedSeed, shippedStart, changed, undoEdits, draftConfig, check, imperial, speedFactor, accelFactor,
  })
}

export type SetupDraft = ReturnType<typeof createSetupDraft>
const KEY: InjectionKey<SetupDraft> = Symbol('tt-setup-draft')

/** Create the draft and provide it to the section components below (call once, in the dialog shell). */
export function provideSetupDraft(): SetupDraft {
  const draft = createSetupDraft()
  provide(KEY, draft)
  return draft
}

/** The draft the dialog shell provided (call from a section component). */
export function useSetupDraft(): SetupDraft {
  const draft = inject(KEY)
  if (!draft) throw new Error('useSetupDraft: no SetupDialog above this component')
  return draft
}
