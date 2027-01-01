/**
 * Whole-scenario validation (TT-15): the checks the setup dialog shows live and
 * `createSimulation` enforces. Errors make a configuration impossible (it cannot
 * start); warnings flag a doubtful one (it can). Findings are catalogue keys plus
 * parameters, rendered with `t()`.
 */
import type { MessageKey, MessageParams } from '../i18n/messages'
import { t } from '../i18n/messages'
import { validateContainerProps } from './containerProps'
import { validateRob } from './robBays'
import { isLoadStowage, LOAD_STOWAGES } from './loadBooking'
import { driversStray, strayingOf } from '../engine/appointments'
import { hasLandside, wayOutFits } from '../engine/landsideGraph'
import { BAYS_PER_RACK, extraSpanM, maxTransferStalls, yardRows } from '../engine/yardLayout'
import { railFitProblems } from '../engine/railLayout'
import { BLOCK_FRONTAGE_M, SCALE_LIMITS, STRESS_SCALE } from './limits'
import { validateOverrides, type CheckMessage, type OverrideCheck } from './overrides'
import { MAX_LOAD_RELEASE_AHEAD, MAX_YARD_RESERVE, type ScenarioConfig, type SubsystemModes } from './types'

export type ScenarioCheck = OverrideCheck

/** Peak of the hourly truck profile (trucks per hour); 0 without a landside. */
export function peakTrucksPerHour(config: ScenarioConfig): number {
  return Math.max(0, ...(config.landside?.hourlyProfile ?? []))
}

/**
 * Impossible subsystem-mode combinations (V11-10): an instant mode that needs equipment the scenario lacks (real is the default and falls back to off), and a running
 * ASC or landside behind a yard that is off. `overrides` (CLI, options) win over `config.subsystems`.
 */
export function validateSubsystemModes(config: ScenarioConfig, overrides: SubsystemModes = {}): CheckMessage[] {
  const modes = { ...config.subsystems, ...overrides }
  const out: CheckMessage[] = []
  if (modes.quay === 'instant' && config.sts.length === 0) out.push({ key: 'setup.check.modeNoSts' })
  if (modes.yard === 'instant' && (config.yard?.blocks.length ?? 0) === 0) out.push({ key: 'setup.check.modeNoBlocks' })
  if (modes.yard === 'off') {
    if (modes.asc !== undefined && modes.asc !== 'off') out.push({ key: 'setup.check.modeYardOff', params: { other: 'ASC' } })
    if (modes.landside !== undefined && modes.landside !== 'off') out.push({ key: 'setup.check.modeYardOff', params: { other: 'landside' } })
  }
  return out
}

export function validateScenario(config: ScenarioConfig, overrides: SubsystemModes = {}): ScenarioCheck {
  const { errors, warnings } = validateOverrides(config)
  const err = (key: MessageKey, params?: MessageParams) => errors.push({ key, params })
  errors.push(...validateSubsystemModes(config, overrides))
  const warn = (key: MessageKey, params?: MessageParams) => warnings.push({ key, params })
  const blocks = config.yard?.blocks ?? []
  const L = config.quay.lengthM
  const lim = SCALE_LIMITS
  const rows = yardRows(config)
  if (blocks.length > 0 && (!Number.isInteger(rows) || rows < lim.rows.min || rows > lim.rows.max)) err('setup.check.yardRows', { min: lim.rows.min, max: lim.rows.max })
  else if (blocks.length > 0) {
    const frontage = BLOCK_FRONTAGE_M + extraSpanM(rows)
    const maxStalls = maxTransferStalls(rows)
    if (blocks.length > lim.blocks.max) err('setup.check.blocks', { min: lim.blocks.min, max: lim.blocks.max })
    else if (blocks.length * frontage > L)
      err('setup.check.frontage', { count: blocks.length, length: blocks.length * frontage, quay: L })
    blocks.forEach((b, i) => {
      const bays = b.bays ?? 20
      const tiers = b.tiers ?? 5
      const pads = b.wtpPads
      const stalls = b.transferStalls ?? 5
      const bad =
        !Number.isInteger(bays) || bays < lim.bays.min || bays > lim.bays.max ||
        !Number.isInteger(tiers) || tiers < lim.tiers.min || tiers > lim.tiers.max ||
        !Number.isInteger(pads) || pads < 1 || pads > lim.pads ||
        !Number.isInteger(stalls) || stalls < 0 || stalls > maxStalls
      if (bad)
        err('setup.check.block', { n: i + 1, maxBays: lim.bays.max, maxTiers: lim.tiers.max, maxPads: lim.pads, maxStalls })
      if (config.yard?.placement && (b.x < frontage / 2 || b.x > L - frontage / 2)) err('setup.check.blockOffQuay', { n: i + 1 })
      else if (b.x < 0 || b.x > L) warn('setup.check.blockOffQuay', { n: i + 1 })
      if ((b.poweredRows ?? []).some((r) => !Number.isInteger(r) || r < 1 || r > rows)) err('setup.check.poweredRows', { n: i + 1, rows })
      const racks = b.reeferRacks ?? 0
      if (!Number.isInteger(racks) || racks < 0 || racks * BAYS_PER_RACK > bays) err('setup.check.reeferRacks', { n: i + 1, bays: Math.max(0, racks) * BAYS_PER_RACK })
      else if (racks > 0 && (b.poweredRows ?? []).length > 0) err('setup.check.racksAndRows', { n: i + 1 })
    })
  }
  const reserve = config.yard?.reserveShare ?? 0
  if (typeof reserve !== 'number' || !(reserve >= 0 && reserve <= MAX_YARD_RESERVE)) err('setup.check.yardReserve', { max: MAX_YARD_RESERVE })
  const ahead = config.yard?.loadReleaseAhead ?? 0
  if (!Number.isInteger(ahead) || ahead < 0 || ahead > MAX_LOAD_RELEASE_AHEAD) err('setup.check.loadReleaseAhead', { max: MAX_LOAD_RELEASE_AHEAD })
  const pace = config.quay.planPace
  if (pace) {
    const waits = [pace.liftExtraS, pace.loadStartS, pace.boxWaitS, pace.hatchExtraS, pace.lashingWaitS]
    if (!waits.every((s) => Number.isFinite(s) && s >= 0) || !(pace.loadBoxesPerHour > 0) || !(pace.dischargeLoadShare >= 0 && pace.dischargeLoadShare <= 1))
      err('setup.check.containerProps', { detail: 'quay.planPace needs waits of 0 s or more, loadBoxesPerHour above 0 and dischargeLoadShare from 0 to 1' })
  }
  const reeferShare = config.cargo.reeferShare ?? 0
  if (!(reeferShare >= 0 && reeferShare <= 1)) err('setup.check.reeferShare')
  else if (reeferShare > 0 && blocks.length > 0 && !blocks.some((b) => (b.poweredRows ?? []).length > 0 || (b.reeferRacks ?? 0) > 0)) err('setup.check.reeferNoPower')
  for (const detail of [...validateContainerProps(config.containerProps), ...validateRob(config)]) err('setup.check.containerProps', { detail })
  const ordering = config.vesselPlanning?.ordering
  if (ordering !== undefined && ordering !== 'as-today' && ordering !== 'pod-weight')
    err('setup.check.containerProps', { detail: `vesselPlanning.ordering must be as-today or pod-weight, got ${String(ordering)}` })
  const stow = config.vesselPlanning?.stowSequence
  if (stow !== undefined && stow !== 'tier') err('setup.check.containerProps', { detail: `vesselPlanning.stowSequence must be tier, got ${String(stow)}` })
  const loadStowage = config.vesselPlanning?.loadStowage
  if (loadStowage !== undefined && !isLoadStowage(loadStowage))
    err('setup.check.loadStowage', { allowed: LOAD_STOWAGES.join(' or '), value: String(loadStowage) })
  const shc = config.shcs?.length ?? 0
  if (shc > lim.shc.max) err('setup.check.shcCount', { min: lim.shc.min, max: lim.shc.max })
  const peak = peakTrucksPerHour(config)
  if (peak > lim.trucksPerHour) err('setup.check.trucks', { max: lim.trucksPerHour })
  for (const detail of stallReverseProblems(config)) err('setup.check.stallReverse', { detail })
  for (const detail of handoverProblems(config)) err('setup.check.handover', { detail })
  for (const detail of railProblems(config)) err('setup.check.rail', { detail })
  const mode = config.yardStart?.mode
  const ready = config.yardStart?.importsReadyPct
  if (ready !== undefined && !(typeof ready === 'number' && ready >= 0 && ready <= 100)) err('setup.check.importsReady')
  if ((mode === 'empty' || mode === 'warmup') && !config.landside) err('setup.check.startNeedsLandside')
  const teams = config.hatch?.lashingTeams
  if (teams !== undefined && !(Number.isInteger(teams) && teams >= 1)) err('setup.check.lashingTeams')
  const { maxEarlyS, maxLateS, noShowProbability } = strayingOf(config)
  const wholeSeconds = (n: unknown) => Number.isInteger(n) && (n as number) >= 0
  if (!wholeSeconds(maxEarlyS) || !wholeSeconds(maxLateS) || !(typeof noShowProbability === 'number' && noShowProbability >= 0 && noShowProbability <= 1)) err('setup.check.attendance')
  // trucks that bring the ships' own boxes: one that stays away would leave its box out, and the ship waiting for it
  else if (driversStray(config) && (mode === 'empty' || mode === 'warmup')) err('setup.check.attendanceStart')
  const measured = config.measurementWarmUpS
  if (measured !== undefined && !(typeof measured === 'number' && Number.isFinite(measured) && measured >= 0)) err('setup.check.measurementWarmUp')
  else if (measured !== undefined && mode === 'warmup') warn('setup.check.warmUpOverridden', { s: measured })
  const maxBays = Math.max(0, ...blocks.map((b) => b.bays ?? 20))
  const heavy =
    config.sts.length > STRESS_SCALE.sts ||
    blocks.length > STRESS_SCALE.blocks ||
    maxBays > STRESS_SCALE.bays ||
    shc > STRESS_SCALE.shc ||
    config.vessels.length > STRESS_SCALE.vessels ||
    peak > STRESS_SCALE.trucksPerHour
  if (heavy) warn('setup.check.heavy')
  // last: worked out from the roads, which only a sound scenario has
  if (errors.length === 0) {
    if (!wayOutFits(config)) err('setup.check.wayOut')
    else for (const detail of railFitProblems(config)) err('setup.check.rail', { detail })
  }
  return { errors, warnings }
}

/** #455: what is wrong with `landside.stallReverse` (absent fields take their defaults). */
function stallReverseProblems(config: ScenarioConfig): string[] {
  const r = config.landside?.stallReverse
  if (r === undefined) return []
  const out: string[] = []
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
  if (r.setupM !== undefined && !(num(r.setupM) && r.setupM > 0 && r.setupM <= 100)) out.push(`setupM must be a number above 0 and at most 100 m, got ${String(r.setupM)}`)
  if (r.reverseSpeedMps !== undefined && !(num(r.reverseSpeedMps) && r.reverseSpeedMps > 0 && r.reverseSpeedMps <= 10))
    out.push(`reverseSpeedMps must be a number above 0 and at most 10 m/s, got ${String(r.reverseSpeedMps)}`)
  if (r.alignPauseS !== undefined && !(num(r.alignPauseS) && r.alignPauseS >= 0 && r.alignPauseS <= 600))
    out.push(`alignPauseS must be a number from 0 to 600 s, got ${String(r.alignPauseS)}`)
  return out
}

/** #577: what is wrong with `landside.handover`. */
function handoverProblems(config: ScenarioConfig): string[] {
  const h = config.landside?.handover
  if (h === undefined) return []
  const out: string[] = []
  if (h.kind !== 'gate-area') out.push(`kind must be gate-area, got ${String(h.kind)}`)
  const count = (name: 'places' | 'carriers', max: number) => {
    if (!(Number.isInteger(h[name]) && h[name] >= 1 && h[name] <= max)) out.push(`${name} must be a whole number from 1 to ${max}, got ${String(h[name])}`)
  }
  count('places', 40)
  count('carriers', 40)
  if (h.fetchAhead !== undefined && typeof h.fetchAhead !== 'boolean') out.push(`fetchAhead must be true or false, got ${String(h.fetchAhead)}`)
  return out
}

/** #564: what is wrong with `rail`. */
function railProblems(config: ScenarioConfig): string[] {
  const r = config.rail
  if (r === undefined) return []
  const out: string[] = []
  const carriers = r.carriers ?? { kind: 'shuttles' as const }
  if (carriers.kind === 'tractors') {
    if (config.landside?.handover) out.push('rail.carriers "tractors" back in at the block ends, so they cannot go with landside.handover')
    if (config.landside?.gate.outAt !== 'far-end') out.push('rail.carriers "tractors" need landside.gate.outAt "far-end": their lane runs where the outbound road would be')
    if (config.landside?.gate.end === 'high-x' || config.landside?.truckRoad === 'stepped') out.push('rail.carriers "tractors" are not built yet for a gate at the high-x end or a stepped truck road (#602)')
    if (config.landside && !hasLandside(config)) out.push('rail.carriers "tractors" need truck places at the block ends (transferStalls)')
    if (!(Number.isInteger(carriers.count) && carriers.count >= 2 * r.stackers && carriers.count <= 30)) out.push(`rail.carriers.count must be a whole number from 2 for each reach stacker to 30, got ${String(carriers.count)}`)
    if (r.rowPlaces !== undefined) out.push('rowPlaces are for shuttle carriers: with tractors every box stands on a trailer')
  } else if (carriers.kind === 'cassettes') {
    if (config.landside?.handover) out.push('rail.carriers "cassettes" are set down at the block ends, so they cannot go with landside.handover')
    if (config.landside?.gate.outAt === 'far-end') out.push('rail.carriers "cassettes" need landside.gate.outAt "gate": their road turns off the outbound road')
    if (config.landside && !hasLandside(config)) out.push('rail.carriers "cassettes" need truck places at the block ends (transferStalls)')
    if (!r.gantries) out.push('rail.carriers "cassettes" need rail.gantries')
    if (!(Number.isInteger(carriers.count) && carriers.count >= 3 * r.stackers && carriers.count <= 80)) out.push(`rail.carriers.count must be a whole number from 3 for each gantry to 80, got ${String(carriers.count)}`)
    if (!(Number.isInteger(carriers.tractors) && carriers.tractors >= 1 && carriers.tractors <= Math.min(40, carriers.count))) out.push(`rail.carriers.tractors must be a whole number from 1 to 40, no more than cassettes, got ${String(carriers.tractors)}`)
    if (r.rowPlaces !== undefined) out.push('rowPlaces are for shuttle carriers: every cassette has a stand of its own')
  } else if (carriers.kind !== 'shuttles') out.push(`rail.carriers.kind must be shuttles, tractors or cassettes, got ${String((carriers as { kind: unknown }).kind)}`)
  else if (!config.landside?.handover) out.push('trains need landside.handover: its shuttle carriers run the boxes between the blocks and the track (or terminal tractors, rail.carriers)')
  if (r.gantries) {
    const { x, z, turnDeg, tracksAtM, tracksM } = r.gantries
    if (tracksM !== undefined && !(tracksM > 0 && tracksM <= 2000)) out.push('rail.gantries.tracksM must be above 0 and at most 2000')
    if (carriers.kind !== 'cassettes') out.push('rail.gantries need rail.carriers "cassettes"')
    if (![x, z].every(Number.isFinite) || !(Math.abs(turnDeg) <= 15)) out.push('rail.gantries need a place (x, z) and an angle turnDeg from -15 to 15')
    if (!(tracksAtM.length >= 1 && tracksAtM.length <= 8 && tracksAtM[0] === 0 && tracksAtM.every((m, i) => i === 0 || m - tracksAtM[i - 1] >= 4))) out.push('rail.gantries.tracksAtM must be 1 to 8 distances from the first track, starting with 0 and at least 4 m apart')
    if (r.wagonType !== 'flat-60') out.push('rail.gantries load flat-60 wagons only')
  }
  const count = (name: 'wagons' | 'boxesIn' | 'boxesOut' | 'rowPlaces' | 'stackers' | 'days' | 'tracks', min: number, max: number) => {
    const v = r[name]
    if (v !== undefined && !(Number.isInteger(v) && v >= min && v <= max)) out.push(`${name} must be a whole number from ${min} to ${max}, got ${String(v)}`)
  }
  count('wagons', 1, 40)
  count('boxesIn', 0, 160)
  count('boxesOut', 0, 160)
  count('stackers', 1, r.gantries ? 6 : 4)
  count('rowPlaces', 1, 60)
  count('days', 1, 14)
  count('tracks', 1, 4)
  if (carriers.kind === 'shuttles' && !((r.rowPlaces ?? 0) >= 3 * r.stackers)) out.push(`rowPlaces must be at least 3 for each reach stacker, got ${r.rowPlaces} for ${r.stackers}`)
  if (r.wagonType !== 'flat-60' && r.wagonType !== 'well-40') out.push(`wagonType must be flat-60 or well-40, got ${String(r.wagonType)}`)
  if (r.maxStack !== 1 && r.maxStack !== 2) out.push(`maxStack must be 1 or 2, got ${String(r.maxStack)}`)
  if (r.wagonType === 'well-40' && r.maxStack !== 2) out.push('well-40 wagons carry two layers of boxes, which the lines around this terminal do not allow (maxStack 1)')
  if (r.timetable.length === 0) out.push('timetable must have at least one train')
  const clock = (s: number) => Number.isFinite(s) && s >= 0 && s < 86_400
  if (r.timetable.some((x) => !clock(x.arriveClockS) || !clock(x.departClockS))) out.push('timetable times must be seconds after midnight, below 86400')
  for (const name of ['listClosesS', 'readyS', 'placingS', 'checksS', 'connectorS'] as const) if (r[name] !== undefined && !(r[name] >= 0)) out.push(`${name} must be 0 or more, got ${String(r[name])}`)
  if (r.liftsPerHour !== undefined && !(r.liftsPerHour >= 1 && r.liftsPerHour <= 40)) out.push(`liftsPerHour must be from 1 to 40, got ${String(r.liftsPerHour)}`)
  return out
}

/** Thrown by `createSimulation` for a configuration with errors. */
export class ScenarioValidationError extends Error {
  readonly errors: CheckMessage[]
  constructor(errors: CheckMessage[]) {
    super(`Invalid scenario: ${errors.map((e) => t(e.key, e.params)).join('; ')}`)
    this.name = 'ScenarioValidationError'
    this.errors = errors
  }
}

/** Errors the engine itself refuses (scale limits and impossible layouts); the dialog also blocks the softer ones, e.g. an empty vessel table. */
const ENGINE_ERROR_KEYS: readonly MessageKey[] = [
  'setup.check.quayLength',
  'setup.check.stsCount',
  'setup.check.blocks',
  'setup.check.block',
  'setup.check.shcCount',
  'setup.check.tooManyVessels',
  'setup.check.trucks',
  'setup.check.frontage',
  'setup.check.startNeedsLandside',
  'setup.check.measurementWarmUp',
  'setup.check.lashingTeams',
  'setup.check.attendance',
  'setup.check.attendanceStart',
  'setup.check.yardReserve',
  'setup.check.loadReleaseAhead',
  'setup.check.stallReverse',
  'setup.check.handover',
  'setup.check.rail',
  'setup.check.wayOut',
  'setup.check.importsReady',
  'setup.check.modeNoSts',
  'setup.check.modeNoBlocks',
  'setup.check.modeYardOff',
]

export function assertValidScenario(config: ScenarioConfig, overrides: SubsystemModes = {}): void {
  const errors = validateScenario(config, overrides).errors.filter((e) => ENGINE_ERROR_KEYS.includes(e.key))
  if (errors.length > 0) throw new ScenarioValidationError(errors)
}
