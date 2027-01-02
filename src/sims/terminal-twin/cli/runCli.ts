/**
 * Headless CLI runner (logic; `run.ts` is the process entry point).
 *
 *   pnpm run tt:run --fixture tracer-1sts-10-boxes [--seed 7] [--until moves:5]
 *                     [--out summary.json] [--events events.jsonl] [--handlers default]
 *                     [--async-mode keep-running|pause] [--strategy dp=name] [--param dp.name=value] [--latency dp=spec]
 *                     [--end time:<s>] [--warm-up <s>] [--patch <json|file>] [--moves-scale 0.5]
 *                     [--log run.log.jsonl --log-level sts=debug,*=warn] [--snapshot s.json]
 *   pnpm run tt:run --from-snapshot s.json --until time:900   (run only a window)
 *
 * Exit codes: 0 ok, 1 invariant violation or engine error, 2 usage error.
 */
import { closeSync, openSync, readFileSync, writeFileSync, writeSync } from 'node:fs'
import { readJsonFile, writeJsonFile } from './snapshotFile'
import { parseLatencySpec } from '../experiment/latencySpec'
import { applyDecisionOverrides, type DecisionOverrides } from '../experiment/decisionOverrides'
import { mergePatch } from '../experiment/mergePatch'
import { readPatchArg } from './scenarioPatch'
import { parseArgs } from 'node:util'
import {
  checkInvariants,
  createSimulation,
  DECISION_POINT_IDS,
  exportRun,
  headlineKpis,
  parseLogVerbosity,
  restoreSimulation,
  SHC_OPERATIONAL_STATES,
  summarizeRun,
  LASHING_WORK,
  type Simulation,
  type AsyncMode,
  type DecisionPointId,
  type DecisionsConfig,
  type EventType,
  type HeadlineKpis,
  type LatencySpec,
  type LogRecord,
  type LogVerbosity,
  type RunCondition,
  type RunSummary,
  type SimSnapshot,
} from '../engine'
import { fixtures } from '../scenario/fixtures'
import { presets } from '../terminals/presets'
import { formatPlanAccuracy } from './planFormat'
import type { EndConditions, ScenarioConfig, SubsystemMode, SubsystemModes } from '../scenario/types'
import { validateSubsystemModes } from '../scenario/validate'
import { isLoadStowage, LOAD_STOWAGES } from '../scenario/loadBooking'
import { ARRIVAL_STOWS, isArrivalStow } from '../scenario/robBays'
import { t } from '../i18n/messages'
import { handlerSets } from './handlerSets'

export const USAGE = `Usage: pnpm run tt:run (--fixture <name|file.json> | --preset <name> | --from-snapshot <file>) [options]

  --fixture <name|path>  Scenario fixture name (${Object.keys(fixtures).join(', ')}) or a ScenarioConfig JSON file
  --preset <name>        Scenario preset (${Object.keys(presets).join(', ') || 'none yet'})
  --from-snapshot <file> Resume from a snapshot (written by --snapshot) and run only from its time on;
                         --events/--log then hold only the window's events
  --seed <n>             Override the scenario seed (not with --from-snapshot)
  --moves-scale <n>      Moves scale of a --preset's vessel calls (TTI presets default 1, Small automated 0.1);
                         e.g. 0.5 for a half-size peak day, without editing TTI_MOVES_SCALE
  --patch <json|file>    JSON Merge Patch (RFC 7396) on the scenario, inline ('{"quay":{"mooringS":90}}') or a file;
                         applied first, before --end, --warm-up and the decision flags (not with --from-snapshot)
  --until <cond>         Stop condition: end (default) | time:<s> | moves:<n> | vessels:<n> | event:<Type>
  --handlers <name>      Handler set: ${Object.keys(handlerSets).join(', ')}
  --async-mode <mode>    keep-running (default) | pause
  --strategy <dp>=<name> Built-in strategy for a decision point (repeatable)
  --param <dp>.<name>=<v> Tuning parameter of the selected strategy, e.g. yardAllocation.TIER_COST_M=20 (repeatable)
  --match-line           Restrict the emptyAllocation=iso-type-best-position strategy to empties of the requesting line
  --latency <dp>=<spec>  Latency injector (repeatable). spec = none | fixed:<ms> | uniform:<min>-<max> | exp:<mean>
                         then optional ,timeout:<pct> ,error:<pct> ,timeoutMs:<ms>
                         e.g. stsGroundPosition=fixed:1500,timeout:5
                         Decision points: ${DECISION_POINT_IDS.join(', ')}
  --subsystem <name>=<mode>  Subsystem mode (repeatable): real | instant | off for quay, berth, yard, shc, asc, landside.
                         instant keeps the events with zero durations; off removes the subsystem. Impossible
                         combinations (e.g. yard=off with asc=real) exit with code 2
  --ordering <name>      Vessel Planning work order inside a package: pod-weight (default) | as-today
  --load-stowage <name>  Load booking: tier-first (default; lowest tier first) | grouped (by profile) | round-robin (the 0.64.0 bookings)
  --arrival-stow <name>  Arrival ROB: layered (ROB in every hold, below the discharge) | rob-bays (whole ROB bays, 0.71.0)
  --no-fail-fast         Keep running after an invariant violation
  --sweep-only           Check the invariants in a full sweep every 1,000 events and where the run stops, not after every event:
                         same event log, much quicker on a whole day; a violation then names the last event before the sweep
  --progress             One line per simulated hour while it runs (moves, ships, trucks, violations, wall time)
  --end <cond>           End condition (repeatable; the first one met ends the run): moves:<n> | vessels:<n> | time:<s>
  --warm-up <s>          Measurement warm-up: KPIs and end conditions count only after it (any yard start;
                         replaces a warm-up yard start's warmUpS; 0 = none)
  --out <file>           Write the run summary JSON
  --kpi-json <file>      Write the KPI report (summary, hourly/shift series, headline, highlights) as JSON
  --kpi-csv <file>       Write every KPI series as CSV (one row per KPI, entity and bucket)
  --events-json <file>   Write the full event log as one JSON array
  --events-csv <file>    Write the full event log as CSV
  --snapshot <file>      Write a snapshot of the run where it stopped (resume with --from-snapshot)
  --events <file>        Write the event log as JSON lines
  --log <file>           Write structured JSON-lines logs (t, eventId, seq, subsystem, level, type, subjects;
                         + causedBy and payload at debug)
  --log-level <spec>     Per-subsystem verbosity, e.g. "sts=debug,vessel=warn,*=info" (default *=info).
                         Levels: off|error|warn|info|debug. Subsystems: scenario, vessel, sts, invariants, …`

export class UsageError extends Error {}

/** Events per write of `--events`. */
const EVENTS_CHUNK = 5000

export function loadScenario(fixture: string | undefined, preset: string | undefined, movesScale?: string): ScenarioConfig {
  if (fixture && preset) throw new UsageError('Use either --fixture or --preset, not both')
  if (movesScale !== undefined && !preset) throw new UsageError('--moves-scale needs --preset')
  if (preset) {
    const build = presets[preset]
    if (!build) throw new UsageError(`Unknown preset "${preset}" (available: ${Object.keys(presets).join(', ') || 'none yet'})`)
    if (movesScale === undefined) return build()
    const scale = Number(movesScale)
    if (!Number.isFinite(scale) || scale <= 0) throw new UsageError(`Bad --moves-scale "${movesScale}" (a number above 0)`)
    return build({ movesScale: scale })
  }
  if (!fixture) throw new UsageError('Missing --fixture or --preset')
  if (fixtures[fixture]) return fixtures[fixture]
  if (fixture.endsWith('.json')) return JSON.parse(readFileSync(fixture, 'utf8')) as ScenarioConfig
  throw new UsageError(`Unknown fixture "${fixture}" (available: ${Object.keys(fixtures).join(', ')})`)
}

export function parseUntil(text: string | undefined): RunCondition {
  if (!text || text === 'end') return {}
  const [kind, value] = text.split(':')
  const n = Number(value)
  if (kind === 'event' && value) return { eventType: value as EventType }
  if (value === undefined || !Number.isFinite(n)) throw new UsageError(`Bad --until "${text}"`)
  if (kind === 'time') return { time: n }
  if (kind === 'moves') return { moves: n }
  if (kind === 'vessels') return { vesselsCompleted: n }
  throw new UsageError(`Bad --until "${text}"`)
}

/** `--end moves:50 --end time:3600`: replaces the scenario's end conditions. */
export function endConditionsFromArgs(args: string[]): EndConditions | undefined {
  if (args.length === 0) return undefined
  const out: EndConditions = {}
  for (const arg of args) {
    const [kind, value] = arg.split(':')
    const n = Number(value)
    if (value === undefined || !Number.isFinite(n) || n <= 0) throw new UsageError(`Bad --end "${arg}"`)
    if (kind === 'moves') out.moves = n
    else if (kind === 'vessels') out.vesselsCompleted = n
    else if (kind === 'time') out.simDurationS = n
    else throw new UsageError(`Bad --end "${arg}" (moves:<n> | vessels:<n> | time:<s>)`)
  }
  return out
}

const SUBSYSTEM_NAMES = ['quay', 'berth', 'yard', 'shc', 'asc', 'landside', 'boom'] as const

/** `--subsystem quay=instant`: merged over the scenario's own `subsystems`; impossible combinations are usage errors. */
function subsystemsFromArgs(base: SubsystemModes | undefined, args: string[]): SubsystemModes | undefined {
  if (args.length === 0) return base
  const out: SubsystemModes = { ...base }
  for (const arg of args) {
    const [name, mode] = arg.split('=')
    if (!(SUBSYSTEM_NAMES as readonly string[]).includes(name))
      throw new UsageError(`Bad --subsystem "${arg}" (subsystems: ${SUBSYSTEM_NAMES.join(', ')})`)
    if (name === 'boom') {
      if (mode !== 'real' && mode !== 'off') throw new UsageError(`Bad --subsystem "${arg}" (boom modes: real, off)`)
      out.boom = mode
      continue
    }
    if (mode !== 'real' && mode !== 'instant' && mode !== 'off') throw new UsageError(`Bad --subsystem "${arg}" (modes: real, instant, off)`)
    out[name as Exclude<(typeof SUBSYSTEM_NAMES)[number], 'boom'>] = mode as SubsystemMode
  }
  return out
}

function splitPoint(text: string, flag: string): [DecisionPointId, string] {
  const eq = text.indexOf('=')
  const named = text.slice(0, eq)
  const dp = (named === 'craneSplit' ? 'cranePlan' : named) as DecisionPointId // #355: craneSplit is the old name of cranePlan
  if (eq < 1 || !DECISION_POINT_IDS.includes(dp))
    throw new UsageError(`Bad ${flag} "${text}" (decision points: ${DECISION_POINT_IDS.join(', ')})`)
  return [dp, text.slice(eq + 1)]
}

function parseLatency(text: string): { latency: LatencySpec; timeoutMs?: number } {
  try {
    return parseLatencySpec(text)
  } catch {
    throw new UsageError(`Bad --latency spec "${text}"`)
  }
}

/** Merge --async-mode / --strategy / --param / --latency over the scenario's own decisions config. */
export function decisionsFromArgs(
  base: DecisionsConfig | undefined,
  asyncMode: string | undefined,
  strategyArgs: string[],
  latencyArgs: string[],
  paramArgs: string[] = [],
): DecisionsConfig | undefined {
  if (asyncMode === undefined && strategyArgs.length === 0 && latencyArgs.length === 0 && paramArgs.length === 0) return base
  const out: DecisionsConfig = { ...base }
  if (asyncMode !== undefined) {
    if (asyncMode !== 'keep-running' && asyncMode !== 'pause') throw new UsageError(`Bad --async-mode "${asyncMode}"`)
    out.asyncMode = asyncMode as AsyncMode
  }
  const overrides: Required<DecisionOverrides> = { strategies: {}, params: {}, latency: {} }
  for (const arg of strategyArgs) {
    const [dp, name] = splitPoint(arg, '--strategy')
    overrides.strategies[dp] = name
  }
  for (const arg of latencyArgs) {
    const [dp, spec] = splitPoint(arg, '--latency')
    parseLatency(spec)
    overrides.latency[dp] = spec
  }
  for (const arg of paramArgs) {
    // <dp>.<name>=<value>
    const m = /^([A-Za-z]+)\.([A-Za-z][A-Za-z0-9_]*)=(.+)$/.exec(arg)
    const value = Number(m?.[3])
    if (!m || !Number.isFinite(value)) throw new UsageError(`Bad --param "${arg}" (expected <dp>.<name>=<number>)`)
    const [dp] = splitPoint(`${m[1]}=`, '--param')
    overrides.params[dp] = { ...overrides.params[dp], [m[2]]: value }
  }
  out.points = applyDecisionOverrides(base?.points, overrides, (_field, message) => new UsageError(message))
  return out
}

function loadSnapshot(file: string): SimSnapshot {
  const snap = readJsonFile<SimSnapshot>(file)
  if (snap.kind !== 'terminal-twin-snapshot') throw new UsageError(`${file} is not a Terminal Twin snapshot`)
  return snap
}

function parseVerbosity(spec: string | undefined): LogVerbosity {
  try {
    return parseLogVerbosity(spec ?? '*=info')
  } catch (err) {
    throw new UsageError((err as Error).message)
  }
}

export function formatSimTime(seconds: number): string {
  const p = (n: number) => String(Math.floor(n)).padStart(2, '0')
  const days = Math.floor(seconds / 86400)
  const rest = seconds - days * 86400
  const hms = `${p(rest / 3600)}:${p((rest % 3600) / 60)}:${(rest % 60).toFixed(3).padStart(6, '0')}`
  return days > 0 ? `day ${days} ${hms}` : hms
}

function formatSummary(s: RunSummary, headline: HeadlineKpis, stopped: string, started: string, processed: number, asyncMode: AsyncMode): string[] {
  const lines = [
    `Terminal Twin, ${s.scenario} (seed ${s.seed})`,
    `Started:          ${started}  [${processed} events processed in this run]`,
    `Stopped:          ${stopped}${s.endReason ? ` (${s.endReason})` : ''}`,
    `Async mode:       ${asyncMode}`,
    `Sim time:         ${formatSimTime(s.kpis.simTimeS)}  [${s.kpis.eventsProcessed} events]`,
    `Event-log hash:   ${s.eventLogHash}`,
    `Moves completed:  ${s.kpis.movesCompleted}`,
    `Vessels done:     ${s.kpis.vesselsCompleted}`,
  ]
  for (const [id, k] of Object.entries(s.kpis.sts))
    lines.push(
      `  ${id.padEnd(15)} ${k.moves} moves in ${k.cycles} cycles (${k.twinLifts} twin-20), ${k.grossMovesPerHour ?? '–'} gross moves/h, rail wait ${k.railWaitS} s`,
    )
  const s3 = (x: number | null) => (x === null ? '–' : `${x} s`)
  for (const [id, v] of Object.entries(s.kpis.vessels))
    lines.push(
      `  ${id.padEnd(15)} ${v.sizeClass}, berth ${v.berthX === null ? '–' : `${v.berthX} m`}, anchorage ${s3(v.anchorageWaitS)}, turnaround ${s3(v.turnaroundS)}, STS ${v.sts.join(' ') || '–'}`,
    )
  const bt = s.kpis.quay.berthTimeS
  lines.push(`Berth time:       ${bt.total} s over ${bt.vessels} vessel(s) (sum of berthed to departed)`)
  lines.push(
    `Quay:             ${s.kpis.quay.vesselsWaited} vessel(s) waited at anchorage, max ${s.kpis.quay.anchorageWaitS.max} s, mean ${s.kpis.quay.anchorageWaitS.mean} s`,
  )
  const hatch = s.kpis.hatch
  if (hatch) {
    lines.push(
      `Hatch covers:     ${hatch.moves} moves (${hatch.removes} off, ${hatch.replaces} on), ${hatch.stsTimeS} s of STS time, ${hatch.waitS} s waiting for lashing`,
    )
    for (const [id, k] of Object.entries(hatch.sts)) lines.push(`  ${id.padEnd(15)} ${k.moves} hatch moves, ${k.timeS} s, waited ${k.waitS} s`)
  }
  const lashing = s.kpis.lashing
  if (lashing) {
    lines.push('Lashing teams:')
    for (const work of LASHING_WORK) {
      const w = lashing[work]
      lines.push(
        `  ${work.padEnd(15)} ${w.done} done, ${w.active} at work, ${w.queued} waiting; ${w.queueS} s queued, ${w.activeS} s of team time; cranes waited ${w.craneWaitS} s, ${w.craneTeamWaitS} s of it for a free team`,
      )
    }
    for (const [id, k] of Object.entries(lashing.sts)) lines.push(`  ${id.padEnd(15)} waited ${k.waitS} s, ${k.teamWaitS} s of it for a free team`)
  }
  const st = s.kpis.loadStowage
  if (st) {
    lines.push(
      `Load stowage:     ${st.loadPackages} load packages, ${st.meanProfilesPerPackage} profiles per package (mean), ${st.freedCellPct} % of ${st.loadBoxes} load boxes in freed cells`,
    )
    for (const [id, v] of Object.entries(st.vessels))
      lines.push(`  ${id.padEnd(15)} arrival fill ${v.arrivalFillPct} % (${v.filledCells} of ${v.cells} cells), ${v.freedCellBoxes} of ${v.loadBoxes} load boxes in freed cells`)
  }
  const hz = s.kpis.horizontal
  if (hz) {
    lines.push(`Horizontal:       ${hz.boxesToWtp} boxes to WTP pads, ${Object.values(hz.shcs).reduce((a, k) => a + k.parkingReturns, 0)} parking returns`)
    for (const [id, k] of Object.entries(hz.shcs))
      lines.push(
        `  ${id.padEnd(15)} ${k.jobs} jobs, ${k.loadedDistanceM} m loaded / ${k.emptyDistanceM} m empty, reservation wait ${k.reservationWaitS} s, ${k.handovers} handovers, ${k.parkingReturns} parking returns, ${k.queueArrivals} queue arrivals`,
        `  ${''.padEnd(15)} state time: ${SHC_OPERATIONAL_STATES.filter((op) => k.stateS[op] > 0)
          .map((op) => `${op} ${k.stateS[op]} s`)
          .join(', ')}`,
      )
    for (const [id, w] of Object.entries(hz.stsGroundPositionWaitS))
      lines.push(`  ${id.padEnd(15)} waited ${w} s for a free ground position`)
    for (const [id, w] of Object.entries(hz.stsStraddleWaitS))
      if (w > 0) lines.push(`  ${id.padEnd(15)} waited ${w} s to gantry while SHCs crossed its path`)
  }
  const h = headline
  const num = (x: number | null, unit = '') => (x === null ? '–' : `${x}${unit}`)
  lines.push(
    'Headline KPIs:',
    `  Gross moves/h:    ${num(h.grossMovesPerHour)}`,
    `  Net moves/h:      ${num(h.netMovesPerHour)}`,
  )
  if (h.shcBusyPct !== null) lines.push(`  SHC busy:         ${num(h.shcBusyPct, ' %')}  (empty travel ratio ${num(h.shcEmptyTravelRatio)})`)
  if (h.shcStateS !== null && h.shcEmptyDistanceM !== null)
    lines.push(
      `  SHC empty travel: ${num(h.shcEmptyDistanceM, ' m')}, ${num(h.shcHandovers)} handovers`,
      `  SHC state time:   ${SHC_OPERATIONAL_STATES.map((op) => `${op} ${h.shcStateS![op]} s`).join(', ')}  (mean per SHC)`,
    )
  if (h.wtpDwellS !== null) lines.push(`  WTP pad dwell:    ${num(h.wtpDwellS, ' s')}`)
  if (h.ascUtilisationPct !== null) lines.push(`  ASC utilisation:  ${num(h.ascUtilisationPct, ' %')}`)
  if (h.yardFillPct !== null) lines.push(`  Yard fill:        ${num(h.yardFillPct, ' %')}`)
  if (h.truckTurnaroundS !== null) lines.push(`  Truck turnaround: ${num(h.truckTurnaroundS, ' s')}  (mean, arrival at the gate to gate-out)`)
  const ls = s.kpis.landside
  if (ls) {
    lines.push(
      `Landside:         ${ls.trucksIn} in, ${ls.trucksOut} out, gate queue max ${ls.gateQueueMax}`,
      `  gate wait ${ls.gateWaitS.mean} s mean / ${ls.gateWaitS.max} s max, gate processing ${ls.gateProcessingS.mean} s, internal drive ${ls.internalDriveS.mean} s, stall wait ${ls.stallWaitS.mean} s`,
      `  turnaround ${ls.totalTurnaroundS.mean} s mean / ${ls.totalTurnaroundS.max} s max, trucks on roads ${ls.road.meanTrucks} mean / ${ls.road.maxTrucks} max`,
    )
    if (ls.holding)
      lines.push(`  holding: ${ls.holding.positions} positions, ${ls.holding.utilisationPct} % used (max ${ls.holding.maxInUse}), ${ls.holding.heldOutside} trucks waited outside`)
    if (ls.appointments) lines.push(`  appointments: ${ls.appointments.booked} booked, ${ls.appointments.moved === undefined ? '' : `${ls.appointments.moved} given another time, `}${ls.appointments.rejected} rejected, ${ls.appointments.swapped} given another job while booking, ${ls.appointments.delayed} delayed`)
    const kept = ls.appointments?.attendance
    if (kept) lines.push(`  drivers: ${kept.early} early, ${kept.onTime} on time, ${kept.late} late, ${kept.noShow} no-shows, ${kept.pending} may still come; ${kept.queueMissed} in time but held up by the queue, ${kept.queueOverrun} still waiting after their slot`)
  }
  const rail = s.kpis.rail
  if (rail) {
    lines.push(`Trains:           ${rail.trainsInTime} of ${rail.trainsReady} ready in time, ${rail.boxesIn} boxes in, ${rail.boxesOut} out, ${rail.missed} missed their train, ${num(rail.landSharePct, ' %')} of the boxes by land`)
    for (const [id, k] of Object.entries(rail.trains)) lines.push(`  ${id.padEnd(15)} ${k.boxesIn} in, ${k.boxesOut} out, ${k.missed} missed, ${k.spareS === null ? 'not ready yet' : `ready ${Math.round(Math.abs(k.spareS) / 60)} min ${k.spareS >= 0 ? 'before' : 'after'} its deadline`}`)
  }
  lines.push('TOS handlers:')
  for (const [dp, h] of Object.entries(s.kpis.handlers)) {
    lines.push(
      `  ${dp.padEnd(18)} ${h.handler}  ${h.calls} calls, ${h.ok} ok, ${h.fallbacks} fallbacks (${h.timeouts} timeouts, ${h.errors} errors${h.lateReplies ? `, ${h.lateReplies} late` : ''})`,
      `  ${''.padEnd(18)} sim latency mean ${h.simLatencyS.mean} s / max ${h.simLatencyS.max} s, wall mean ${h.wallLatencyMs.mean} ms / max ${h.wallLatencyMs.max} ms, backlog ${h.pending} (max ${h.maxPending}), idle caused ${h.equipmentIdleS} s`,
    )
  }
  lines.push(`Invariants:       ${s.invariants.enabled ? `${s.invariants.checks} checks, ${s.invariants.violations} violations` : 'off'}`)
  const e = s.firstError
  lines.push(`First error:      ${e ? `event #${e.eventId} at ${formatSimTime(e.t)}: ${e.message}` : 'none'}`)
  return lines
}

/** A run condition that never stops the run: it prints a line at the first event of each simulated hour. */
function hourlyProgress(sim: Simulation, print: (line: string) => void): () => boolean {
  const startedMs = Date.now()
  let hour = Math.floor(sim.now / 3600)
  return () => {
    if (sim.now < (hour + 1) * 3600) return false
    hour = Math.floor(sim.now / 3600)
    const k = sim.kpiReport()
    const trucks = k.landside ? `, trucks ${k.landside.trucksIn} in ${k.landside.trucksOut} out` : ''
    print(`${formatSimTime(hour * 3600)}  ${k.movesCompleted} moves, ${k.vesselsCompleted} ships done${trucks}, ${sim.invariantReport().violations.length} violations, ${Math.round((Date.now() - startedMs) / 1000)} s`)
    return false
  }
}

/** Run the CLI; returns the process exit code. `print` receives output lines. */
export function runCli(argv: string[], print: (line: string) => void = console.log): number {
  try {
    const { values } = parseArgs({
      args: argv,
      options: {
        fixture: { type: 'string' },
        preset: { type: 'string' },
        'from-snapshot': { type: 'string' },
        seed: { type: 'string' },
        'moves-scale': { type: 'string' },
        patch: { type: 'string' },
        until: { type: 'string' },
        handlers: { type: 'string', default: 'default' },
        'no-fail-fast': { type: 'boolean', default: false },
        'sweep-only': { type: 'boolean', default: false },
        progress: { type: 'boolean', default: false },
        subsystem: { type: 'string', multiple: true, default: [] },
        ordering: { type: 'string' },
        'load-stowage': { type: 'string' },
        'arrival-stow': { type: 'string' },
        out: { type: 'string' },
        events: { type: 'string' },
        'async-mode': { type: 'string' },
        strategy: { type: 'string', multiple: true, default: [] },
        param: { type: 'string', multiple: true, default: [] },
        latency: { type: 'string', multiple: true, default: [] },
        'match-line': { type: 'boolean', default: false },
        snapshot: { type: 'string' },
        log: { type: 'string' },
        'log-level': { type: 'string' },
        end: { type: 'string', multiple: true, default: [] },
        'warm-up': { type: 'string' },
        'kpi-json': { type: 'string' },
        'kpi-csv': { type: 'string' },
        'events-json': { type: 'string' },
        'events-csv': { type: 'string' },
        help: { type: 'boolean', default: false },
      },
      strict: true,
    })
    if (values.help) {
      print(USAGE)
      return 0
    }
    const fromFile = values['from-snapshot']
    if (fromFile && (values.fixture || values.preset || values.seed !== undefined || values['moves-scale'] !== undefined))
      throw new UsageError('--from-snapshot takes scenario and seed from the snapshot: drop --fixture/--preset/--seed/--moves-scale')
    const start = fromFile ? loadSnapshot(fromFile) : null
    let config = start ? start.config : loadScenario(values.fixture, values.preset, values['moves-scale'])
    if (values.patch !== undefined) {
      if (start) throw new UsageError('--from-snapshot takes the scenario from the snapshot: drop --patch')
      let patch: Record<string, unknown>
      try {
        patch = readPatchArg(values.patch)
      } catch (err) {
        throw new UsageError((err as Error).message)
      }
      config = mergePatch(config, patch) as ScenarioConfig
    }
    const decisionFlags =
      values['async-mode'] !== undefined || values.strategy.length > 0 || values.latency.length > 0 || values.param.length > 0
    if (start && decisionFlags)
      throw new UsageError('--from-snapshot takes decision settings from the snapshot: drop --async-mode/--strategy/--param/--latency')
    const endConditions = endConditionsFromArgs(values.end)
    if (start && endConditions) throw new UsageError('--from-snapshot takes end conditions from the snapshot: drop --end')
    if (endConditions) config = { ...config, endConditions }
    if (values['warm-up'] !== undefined) {
      if (start) throw new UsageError('--from-snapshot takes the warm-up from the snapshot: drop --warm-up')
      const warmUpS = Number(values['warm-up'])
      if (values['warm-up'].trim() === '' || !Number.isFinite(warmUpS) || warmUpS < 0) throw new UsageError(`Bad --warm-up "${values['warm-up']}" (seconds, 0 or more)`)
      config = { ...config, measurementWarmUpS: warmUpS }
    }
    const decisions = decisionsFromArgs(config.decisions, values['async-mode'], values.strategy, values.latency, values.param)
    if (decisions !== config.decisions) config = { ...config, decisions }
    if (values['match-line']) {
      if (start) throw new UsageError('--from-snapshot takes the empty allocation options from the snapshot: drop --match-line')
      config = { ...config, emptyAllocation: { ...config.emptyAllocation, matchLine: true } }
    }
    if (values.subsystem.length > 0) {
      if (start) throw new UsageError('--from-snapshot takes subsystem modes from the snapshot: drop --subsystem')
      config = { ...config, subsystems: subsystemsFromArgs(config.subsystems, values.subsystem) }
      const problems = validateSubsystemModes(config)
      if (problems.length > 0) throw new UsageError(problems.map((p) => t(p.key, p.params)).join('; '))
    }
    if (values.ordering !== undefined) {
      if (start) throw new UsageError('--from-snapshot takes the ordering from the snapshot: drop --ordering')
      if (values.ordering !== 'as-today' && values.ordering !== 'pod-weight')
        throw new UsageError(`Bad --ordering "${values.ordering}" (as-today | pod-weight)`)
      config = { ...config, vesselPlanning: { ...config.vesselPlanning, ordering: values.ordering } }
    }
    const loadStowage = values['load-stowage']
    if (loadStowage !== undefined) {
      if (start) throw new UsageError('--from-snapshot takes the load stowage from the snapshot: drop --load-stowage')
      if (!isLoadStowage(loadStowage)) throw new UsageError(`Bad --load-stowage "${loadStowage}" (${LOAD_STOWAGES.join(' | ')})`)
      config = { ...config, vesselPlanning: { ...config.vesselPlanning, loadStowage } }
    }
    const arrivalStow = values['arrival-stow']
    if (arrivalStow !== undefined) {
      if (start) throw new UsageError('--from-snapshot takes the arrival stow from the snapshot: drop --arrival-stow')
      if (!isArrivalStow(arrivalStow)) throw new UsageError(`Bad --arrival-stow "${arrivalStow}" (${ARRIVAL_STOWS.join(' | ')})`)
      config = { ...config, vesselPlanning: { ...config.vesselPlanning, arrivalStow } }
    }
    const seed = values.seed === undefined ? undefined : Number(values.seed)
    if (seed !== undefined && !Number.isInteger(seed)) throw new UsageError(`Bad --seed "${values.seed}"`)
    const handlers = handlerSets[values.handlers]
    if (!handlers) throw new UsageError(`Unknown handler set "${values.handlers}"`)
    const condition = parseUntil(values.until)
    const verbosity = parseVerbosity(values['log-level'])
    const logLines: string[] = []
    const log = values.log
      ? { verbosity, write: (r: LogRecord) => void logLines.push(JSON.stringify(r)) }
      : undefined

    const options = { invariants: { failFast: !values['no-fail-fast'], perEvent: !values['sweep-only'] }, log }
    const startNow = start ? start.state.now : 0
    const sim = start
      ? restoreSimulation(start, handlers, options, { adopt: true })
      : createSimulation(config, handlers, { ...options, seed })
    const firstNewEvent = sim.eventLog().length
    const result = sim.runUntil(values.progress ? { ...condition, predicate: hourlyProgress(sim, print) } : condition)
    const summary = summarizeRun(sim)
    const startedAt = start ? `snapshot at ${formatSimTime(startNow)} (after ${firstNewEvent} events)` : 'scenario start'
    const headline = headlineKpis(sim.kpiSeries(), sim.kpiReport())
    for (const line of formatSummary(summary, headline, result.reason, startedAt, result.eventsProcessed, sim.asyncMode)) print(line)
    for (const line of formatPlanAccuracy(sim.planAccuracy())) print(line)
    // a run that stops at a condition gets no closing sweep from the engine
    const atStop = values['sweep-only'] && result.reason === 'condition' ? checkInvariants(sim.snapshot().state, sim.config) : []
    for (const v of atStop) print(`Broken at the stop: [${v.invariant}] ${v.message}`)
    if (values.out) writeFileSync(values.out, `${JSON.stringify(summary, null, 2)}\n`)
    if (values.snapshot) writeJsonFile(values.snapshot, sim.snapshot())
    if (values.log) writeFileSync(values.log, logLines.length ? `${logLines.join('\n')}\n` : '')
    for (const [flag, kind] of [
      ['kpi-json', 'kpi-json'],
      ['kpi-csv', 'kpi-csv'],
      ['events-json', 'events-json'],
      ['events-csv', 'events-csv'],
    ] as const) {
      const file = values[flag]
      if (file) writeFileSync(file, exportRun(sim, kind))
    }
    if (values.events) {
      // Written in chunks: the whole log of a full-size peak day as one string is past V8's string limit.
      const log = sim.eventLog()
      const fd = openSync(values.events, 'w')
      try {
        for (let i = firstNewEvent; i < log.length; i += EVENTS_CHUNK) {
          writeSync(fd, `${log.slice(i, i + EVENTS_CHUNK).map((e) => JSON.stringify(e)).join('\n')}\n`)
        }
      } finally {
        closeSync(fd)
      }
    }
    return summary.invariants.violations > 0 || atStop.length > 0 || summary.firstError ? 1 : 0
  } catch (err) {
    if (err instanceof UsageError || (err as { code?: string }).code?.startsWith('ERR_PARSE_ARGS')) {
      print(`Error: ${(err as Error).message}`)
      print(USAGE)
      return 2
    }
    throw err
  }
}
