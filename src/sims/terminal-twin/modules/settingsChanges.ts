/**
 * What the settings differ in from the scenario as shipped (#636): a pure comparison of two sets of the setup draft's fields
 * (`composables/useSetupDraft.ts`), in the names and units of the dialog. Values are compared as the dialog shows them, so
 * typing the old number back leaves nothing. Fields that the present choices hide are left out. No terminal is built for it.
 */
import { DECISION_POINT_IDS, type DecisionPointId, type DecisionsConfig, type LatencyDelay } from '../engine'
import type { YardSetup } from '../scenario/builder'
import type { ArrivalStow, AscKinematics, LoadStowage, ScenarioConfig, ShcKinematics, StsKinematics, SubsystemMode, VesselConfig, YardStartMode } from '../scenario/types'
import { VESSEL_CLASSES } from '../scenario/vesselClasses'
import type { Formatter } from '../i18n/format'
import { declaredParams, paramLabel, paramNumber, setParam, strategyOf } from './strategyTuning'
import { t, tCount, type MessageKey } from '../i18n/messages'
import type { EndFields } from './endConditions'

export interface SetupFields {
  quayLengthM: number
  stsCount: number
  vessels: VesselConfig[]
  dwellMedianH: number
  poolCount: number
  poolAgeDays: number
  stsK: StsKinematics
  moveVariationPct: number
  driverVariabilityPct: number
  peakTrucks: number
  gateIn: number
  gateOut: number
  trucksAt: 'gate' | 'blocks'
  truckPlaces: number
  truckShuttles: number
  trainsPerDay: number
  doubleStack: boolean
  decisions: DecisionsConfig
  modes: Record<'quay' | 'berth' | 'yard', SubsystemMode>
  arrivalStow: ArrivalStow
  /** Empty = as many as needed. */
  lashingTeams: number | ''
  loadStowage: LoadStowage
  endFields: EndFields
  shcCount: number
  shcTwinCarry: boolean
  shcK: ShcKinematics
  yardBlocks: YardSetup['blocks'][number][]
  ascK: AscKinematics
  ascsPerBlock: 1 | 2
  avoidDigs: boolean
  startMode: YardStartMode
  startTargetPct: number
  startWarmUpH: number
  /** The config of a file, where it has more of its own than these fields show (#670). */
  base?: ScenarioConfig | null
}

export interface SettingsContext {
  fmt: Formatter
  imperial: boolean
  /** Shown speed per m/s, and shown acceleration per m/s². */
  speedFactor: number
  accelFactor: number
  /** Parts of the dialog this scenario has. */
  hasShcs: boolean
  hasBlocks: boolean
  hasLandside: boolean
  hasTrains: boolean
  mayDoubleStack: boolean
  /** Start of the run, for arrival times; null while the field is not a date. */
  startDate: Date | null
}

export interface SettingsChange {
  label: string
  from: string
  to: string
}
/** The changes of one part of the dialog, one ship, one block or one decision point. */
export interface SettingsChangeGroup {
  title: string
  changes: SettingsChange[]
}

type Value = string | number | null | undefined

export function settingsChanges(from: SetupFields, to: SetupFields, c: SettingsContext): SettingsChangeGroup[] {
  const groups: SettingsChangeGroup[] = []
  const shown = (v: Value): string => (v === null || v === undefined || v === '' ? t('unit.none') : typeof v === 'number' ? c.fmt.number(v, 2) : v)

  /** One part of the dialog: the rows whose shown value changed. */
  function group(title: string, rows: (false | [label: string, from: Value, to: Value])[]): void {
    const changes = rows.flatMap((r) => {
      if (!r) return []
      const [a, b] = [shown(r[1]), shown(r[2])]
      return a === b ? [] : [{ label: r[0], from: a, to: b }]
    })
    if (changes.length > 0) groups.push({ title, changes })
  }
  const both = (label: string, of: (f: SetupFields) => Value): [string, Value, Value] => [label, of(from), of(to)]

  const speedUnit = t(c.imperial ? 'unit.label.mih' : 'unit.label.kmh')
  const accelUnit = t(c.imperial ? 'unit.label.fts2' : 'unit.label.ms2')
  const speed = (key: MessageKey, of: (f: SetupFields) => number) => both(t(key, { unit: speedUnit }), (f) => of(f) * c.speedFactor)
  const accel = (key: MessageKey, of: (f: SetupFields) => number) => both(t(key, { unit: accelUnit }), (f) => of(f) * c.accelFactor)

  if (to.base) group(t('setup.changes.file'), [[t('setup.changes.fileOther'), t('setup.changes.fileShipped'), t('setup.changes.fileOwn')]])
  vesselChanges(from.vessels, to.vessels, c, group)
  group(t('setup.flows.title'), [
    both(t('setup.flows.dwellMedianH'), (f) => f.dwellMedianH),
    both(t('setup.flows.poolCount'), (f) => f.poolCount),
    both(t('setup.flows.poolAgeDays'), (f) => f.poolAgeDays),
  ])

  group(t('setup.changes.quay'), [both(t('setup.quayLength'), (f) => f.quayLengthM), both(t('setup.stsCount'), (f) => f.stsCount)])
  group(t('setup.sts.title'), [
    speed('setup.sts.gantrySpeed', (f) => f.stsK.gantry.vMax),
    speed('setup.sts.trolleySpeed', (f) => f.stsK.trolley.vMax),
    speed('setup.sts.hoistLoadedSpeed', (f) => f.stsK.hoistLoaded.vMax),
    speed('setup.sts.hoistEmptySpeed', (f) => f.stsK.hoistEmpty.vMax),
    both(t('setup.sts.lockTime'), (f) => f.stsK.lockS),
    both(t('setup.sts.unlockTime'), (f) => f.stsK.unlockS),
    both(t('setup.sts.variationPct'), (f) => f.moveVariationPct),
    c.hasShcs && both(t('setup.shc.driverVariabilityPct'), (f) => f.driverVariabilityPct),
  ])
  if (c.hasLandside)
    group(t('setup.landside.title'), [
      both(t('setup.landside.peakTrucks'), (f) => f.peakTrucks),
      both(t('setup.landside.gateIn'), (f) => f.gateIn),
      both(t('setup.landside.gateOut'), (f) => f.gateOut),
      both(t('setup.landside.trucksAt'), (f) => t(`setup.landside.trucksAt.${f.trucksAt}`)),
      to.trucksAt === 'gate' && both(t('setup.landside.places'), (f) => f.truckPlaces),
      to.trucksAt === 'gate' && both(t('setup.landside.shuttles'), (f) => f.truckShuttles),
      c.hasTrains && both(t('setup.landside.trains'), (f) => (f.trainsPerDay === 0 ? t('setup.landside.trains.none') : f.trainsPerDay)),
      c.hasTrains && to.trainsPerDay > 0 && c.mayDoubleStack && both(t('setup.landside.stack'), (f) => t(f.doubleStack ? 'setup.landside.stack.double' : 'setup.landside.stack.single')),
    ])
  if (c.hasShcs)
    group(t('setup.shc.title'), [
      both(t('setup.shc.count'), (f) => f.shcCount),
      speed('setup.shc.emptySpeed', (f) => f.shcK.driveEmpty.vMax),
      speed('setup.shc.loadedSpeed', (f) => f.shcK.driveLoaded.vMax),
      accel('setup.shc.accel', (f) => f.shcK.driveEmpty.accel),
      accel('setup.shc.decel', (f) => f.shcK.driveEmpty.decel),
      both(t('setup.shc.lockTime'), (f) => f.shcK.lockS),
      both(t('setup.shc.unlockTime'), (f) => f.shcK.unlockS),
      both(t('setup.shc.twinCarry'), (f) => t(f.shcTwinCarry ? 'setup.changes.on' : 'setup.changes.off')),
    ])
  if (c.hasBlocks) {
    group(t('setup.yard.title'), [
      both(t('setup.yard.blocks'), (f) => f.yardBlocks.length),
      both(t('setup.yard.ascs'), (f) => f.ascsPerBlock),
      both(t('setup.yard.avoidDigs'), (f) => t(f.avoidDigs ? 'setup.changes.on' : 'setup.changes.off')),
      both(t('setup.yard.start'), (f) => t(`setup.yard.start.${f.startMode}`)),
      to.startMode === 'prefilled' && both(t('setup.yard.targetPct'), (f) => f.startTargetPct),
      to.startMode === 'warmup' && both(t('setup.yard.warmUpH'), (f) => f.startWarmUpH),
      speed('setup.yard.gantrySpeed', (f) => f.ascK.gantry.vMax),
      speed('setup.yard.trolleySpeed', (f) => f.ascK.trolley.vMax),
      speed('setup.yard.hoistSpeed', (f) => f.ascK.hoistLoaded.vMax),
      both(t('setup.yard.lockTime'), (f) => f.ascK.lockS),
      both(t('setup.yard.unlockTime'), (f) => f.ascK.unlockS),
    ])
    blockChanges(from.yardBlocks, to.yardBlocks, group)
  }
  group(t('setup.planning.title'), [
    both(t('setup.planning.arrivalStow'), (f) => t(`setup.planning.arrivalStow.${f.arrivalStow}`)),
    both(t('setup.planning.loadStowage'), (f) => f.loadStowage),
    both(t('setup.planning.lashingTeams'), (f) => (f.lashingTeams === '' ? t('setup.planning.lashingTeams.any') : f.lashingTeams)),
  ])
  group(t('setup.modes.title'), (['quay', 'berth', 'yard'] as const).map((m) => both(t(`setup.modes.${m}`), (f) => t(`setup.modes.${f.modes[m]}`))))
  group(t('setup.end.title'), [
    both(t('setup.end.vessels'), (f) => endValue(f.endFields.vessels, 'setup.end.vesselsPlaceholder')),
    both(t('setup.end.hours'), (f) => endValue(f.endFields.hours, 'setup.end.off')),
    both(t('setup.end.moves'), (f) => endValue(f.endFields.moves, 'setup.end.off')),
  ])
  group(t('setup.decisions.title'), [both(t('setup.decisions.asyncMode'), (f) => t(`setup.decisions.mode.${f.decisions.asyncMode ?? 'keep-running'}`))])
  for (const id of DECISION_POINT_IDS) {
    const point = (f: SetupFields) => f.decisions.points?.[id]
    const delay = (f: SetupFields): LatencyDelay => point(f)?.latency?.delay ?? { kind: 'none' }
    group(id, [
      both(t('setup.decisions.strategy'), (f) => strategyOf(f.decisions, id)),
      ...paramChanges(from.decisions, to.decisions, id, c.fmt),
      both(t('setup.decisions.latency'), (f) => t(`setup.decisions.delay.${delay(f).kind}`)),
      both(t('setup.decisions.delayMs'), (f) => delayMs(delay(f))),
      both(t('setup.decisions.timeoutPct'), (f) => point(f)?.latency?.timeoutPct ?? 0),
      both(t('setup.decisions.errorPct'), (f) => point(f)?.latency?.errorPct ?? 0),
    ])
  }
  return groups
}

/** An end condition left empty reads as the field's own hint. Number fields hand back a number or ''. */
function endValue(v: string | number | null, empty: MessageKey): Value {
  const text = String(v ?? '').trim()
  return text === '' ? t(empty) : Number(text)
}

/** The strategy numbers that are set on either side. One the strategy does not take reads as none. */
function paramChanges(from: DecisionsConfig, to: DecisionsConfig, id: DecisionPointId, fmt: Formatter): [label: string, from: Value, to: Value][] {
  const inForce = (d: DecisionsConfig, name: string): Value => {
    const spec = declaredParams(id, strategyOf(d, id))[name]
    return spec ? paramNumber(fmt, setParam(d, id, name) ?? spec.default) : null
  }
  const declared = { ...declaredParams(id, strategyOf(from, id)), ...declaredParams(id, strategyOf(to, id)) }
  return Object.entries(declared)
    .filter(([name]) => [from, to].some((d) => setParam(d, id, name) !== undefined))
    .map(([name, spec]) => [paramLabel(name, spec), inForce(from, name), inForce(to, name)])
}

/** The one number a delay takes in the dialog. */
function delayMs(d: LatencyDelay): number | null {
  return d.kind === 'fixed' ? d.ms : d.kind === 'exponential' ? d.meanMs : d.kind === 'uniform' ? d.maxMs : null
}

type AddGroup = (title: string, rows: (false | [label: string, from: Value, to: Value])[]) => void

function vesselChanges(from: readonly VesselConfig[], to: readonly VesselConfig[], c: SettingsContext, group: AddGroup): void {
  // a generated schedule gives the same ids to other ships: it replaces the table, it does not edit its rows
  const was = new Map(from.map((v) => [v.id, v]))
  const kept = to.filter((v) => was.get(v.id)?.name === v.name)
  const ships = (n: number): string => tCount('setup.changes.ships', n, { n: c.fmt.number(n, 0) })
  if (kept.length === 0 && from.length > 0 && to.length > 0) {
    group(t('setup.vessels'), [[t('setup.changes.replaced'), t('setup.changes.shipped', { ships: ships(from.length) }), t('setup.changes.own', { ships: ships(to.length) })]])
    return
  }
  const arrival = (v: VesselConfig): Value => {
    if (!c.startDate) return v.arrivalS / 3600
    const at = c.fmt.dateTime(new Date(c.startDate.getTime() + v.arrivalS * 1000))
    return `${at.date} ${at.time}`
  }
  const empties = (v: VesselConfig): number => (v.empties ?? []).reduce((n, e) => n + e.count, 0)
  /** An added row has no name of its own yet, only its id: then the row in the table names it. */
  const nameOf = (v: VesselConfig, list: readonly VesselConfig[]): string => (v.name === v.id ? t('setup.changes.shipRow', { n: list.indexOf(v) + 1 }) : v.name)

  for (const v of kept) {
    const o = was.get(v.id)!
    group(nameOf(v, to), [
      [t('vessels.col.arrival'), arrival(o), arrival(v)],
      [t('vessels.col.sizeClass'), VESSEL_CLASSES[o.sizeClass].label, VESSEL_CLASSES[v.sizeClass].label],
      [t('vessels.col.discharge'), o.discharge ?? 0, v.discharge ?? 0],
      [t('vessels.col.tsIn'), o.dischargeTransshipment ?? 0, v.dischargeTransshipment ?? 0],
      [t('vessels.col.load'), o.load ?? 0, v.load ?? 0],
      [t('vessels.col.transshipment'), o.transshipment ?? 0, v.transshipment ?? 0],
      [t('vessels.col.empties'), empties(o), empties(v)],
      [t('vessels.col.maxSts'), o.maxSts, v.maxSts],
    ])
  }
  const [added, removed] = [to.filter((v) => !kept.includes(v)), from.filter((v) => !kept.some((k) => k.id === v.id))]
  group(t('setup.vessels'), [
    [t('setup.changes.added'), null, added.map((v) => nameOf(v, to)).join(', ')],
    [t('setup.changes.removed'), removed.map((v) => nameOf(v, from)).join(', '), null],
  ])
}

const BLOCK_FIELDS = [
  ['bays', 'setup.yard.bays'],
  ['tiers', 'setup.yard.tiers'],
  ['wtpPads', 'setup.yard.wtpPads'],
  ['transferStalls', 'setup.yard.stalls'],
] as const

/** A field set the same in every block is one line; the rest goes by block. Added and removed blocks show in the count. */
function blockChanges(from: SetupFields['yardBlocks'], to: SetupFields['yardBlocks'], group: AddGroup): void {
  const n = Math.min(from.length, to.length)
  const same = (list: SetupFields['yardBlocks'], key: (typeof BLOCK_FIELDS)[number][0]): boolean => list.slice(0, n).every((b) => b[key] === list[0][key])
  const uniform = BLOCK_FIELDS.filter(([key]) => n > 1 && same(from, key) && same(to, key))
  group(t('setup.yard.allBlocks'), uniform.map(([key, label]) => [t(label), from[0][key], to[0][key]]))
  const rest = BLOCK_FIELDS.filter((f) => !uniform.includes(f))
  for (let i = 0; i < n; i++) group(t('setup.yard.block', { n: i + 1 }), rest.map(([key, label]) => [t(label), from[i][key], to[i][key]]))
}
