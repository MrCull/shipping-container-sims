/** What a run that goes to its own end got done (#659): the ship work asked for and done, box by box, and when it was over. */
import { ENGINE_VERSION, hashDigest, HASH_SEED, hashUpdate, headlineKpis, type Simulation, type SimStatus } from '../engine'

export interface RunCompletion {
  engineVersion: string
  scenario: string
  seed: number
  status: SimStatus
  /** Simulated seconds from the start to the end of the run, unrounded. */
  finishedAtS: number
  /** Ship work of the bay plans: `<vessel> discharge <box>` or `<vessel> load <box>`, sorted. */
  planned: string[]
  /** Ship work done, in the same form. */
  done: string[]
  /** Vessels that left, sorted. */
  departed: string[]
  /** The headline KPI, as reported. */
  shcEmptyDistanceM: number | null
  /** How often a shuttle carrier went from a box of one kind (discharge, load) straight to one of the other. */
  shcKindSwitches: number
  /** Digest of every event but the scenario's start and the decisions, which name the strategy: two runs with the same one did the same things at the same moments. */
  trace: string
}

type Kind = 'discharge' | 'load'
const work = (vesselId: string, kind: Kind, containerId: string): string => `${vesselId} ${kind} ${containerId}`

/** The ship work in the bay plans as they are now: ask before the run starts. */
function plannedWork(sim: Simulation): { entries: string[]; kindOf: Map<string, Kind>; vesselOf: Map<string, string> } {
  const entries: string[] = []
  const kindOf = new Map<string, Kind>()
  const vesselOf = new Map<string, string>()
  const add = (vesselId: string, kind: Kind, id: string): void => {
    entries.push(work(vesselId, kind, id))
    kindOf.set(id, kind)
    vesselOf.set(id, vesselId)
  }
  for (const slot of sim.query.vesselSlots()) {
    if (slot.purpose === 'discharge' && slot.containerId) add(slot.vesselId, 'discharge', slot.containerId)
    if (slot.plannedContainerId) add(slot.vesselId, 'load', slot.plannedContainerId)
  }
  return { entries: entries.sort(), kindOf, vesselOf }
}

/** Not in the trace: they name the strategy, which differs by design. */
const NOT_TRACED = new Set<string>(['ScenarioStarted', 'DecisionRequested', 'DecisionResolved'])

/** Runs a fresh simulation to its own end condition and says what it got done. */
export function runToCompletion(sim: Simulation): RunCompletion {
  const { entries, kindOf, vesselOf } = plannedWork(sim)
  sim.runUntil({})
  const done: string[] = []
  const departed: string[] = []
  const lastKind = new Map<string, Kind>()
  let shcKindSwitches = 0
  let trace = HASH_SEED
  for (const e of sim.eventLog()) {
    if (!NOT_TRACED.has(e.type)) trace = hashUpdate(trace, `${e.t}|${e.type}|${JSON.stringify(e.payload)}`)
    if (e.type === 'StsGrounded') {
      const { containerId } = e.payload
      done.push(work(vesselOf.get(containerId) ?? '?', 'discharge', containerId))
    } else if (e.type === 'StsLoaded') {
      done.push(work(e.payload.vesselId, 'load', e.payload.containerId))
    } else if (e.type === 'VesselDeparted') {
      departed.push(e.payload.vesselId)
    } else if (e.type === 'ShcJobAssigned') {
      const { shcId, containerId } = e.payload
      const kind = kindOf.get(containerId)
      const last = lastKind.get(shcId)
      if (kind && last && kind !== last) shcKindSwitches++
      if (kind) lastKind.set(shcId, kind)
    }
  }
  return {
    engineVersion: ENGINE_VERSION,
    scenario: sim.config.name,
    seed: sim.seed,
    status: sim.status,
    finishedAtS: sim.query.now(),
    planned: entries,
    done: done.sort(),
    departed: departed.sort(),
    shcEmptyDistanceM: headlineKpis(sim.kpiSeries(), sim.kpiReport()).shcEmptyDistanceM,
    shcKindSwitches,
    trace: hashDigest(trace),
  }
}
