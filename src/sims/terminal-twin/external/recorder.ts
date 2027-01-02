/**
 * Runs a scenario whose shuttle decisions come from outside (#666), and keeps what a replay needs. The transport and the
 * clock are passed in: HTTP in the CLI, scripted ones in the tests.
 *
 * For every batch: send all requests, wait until each has an answer or ran out of time, then apply them in request order.
 * A call has one attempt at a time. A callback of an attempt that is no longer the current one (after a stop or a
 * restore) is ignored; one that comes after its call was settled is only counted.
 */
import { createSimulation, DEFAULT_DECISION_TIMEOUT_MS, ENGINE_VERSION, summarizeRun, type SimSnapshot, type Simulation, type StopReason } from '../engine'
import type { ScenarioConfig } from '../scenario/types'
import { applyOutcome, eventRef, nextBatch, startRef, type CallOutcome, type Consequence, type OpenCall } from './batches'
import { BUNDLE_FORMAT, BUNDLE_VERSION, comparableSummary, type Bundle } from './bundle'
import { CONTRACT_VERSION, DECISION_POINT, DECISION_VERSION, DISPATCH_PATH, readReply, type FailureCode, type RawReply, type RequestEnvelope } from './contract'

export interface Clock {
  /** Wall time in ms; only differences are used. */
  now(): number
  /** Calls `fn` after `ms`; returns how to cancel it. */
  after(ms: number, fn: () => void): () => void
}

export interface TransportEvents {
  /** The whole answer is in. */
  reply(raw: RawReply): void
  failure(code: FailureCode, detail: string): void
}

/** Sends one request, once: no retry, no redirect. Returns how to give up on it. */
export type Transport = (envelope: RequestEnvelope, on: TransportEvents) => () => void

/** A call with its first outcome and what the engine made of it. */
export interface CallRecord extends OpenCall {
  /** Branch it was sent for: calls made before a checkpoint keep the branch of then. */
  branchId: string
  outcome: CallOutcome
  consequence: Consequence
}

/** Measured or counted outside the engine: for a person to read, never compared. */
export interface Diagnostics {
  /** Wall time per call, in the order they were applied (ms). A timeout counts as its limit. */
  wallMs: number[]
  /** Order in which answers came in, with the time since the request was sent. */
  arrivals: { correlationId: string; afterMs: number; as: 'used' | 'late' | 'duplicate' }[]
}

interface OpenBatch {
  calls: { call: OpenCall; branchId: string; outcome?: CallOutcome; wallMs: number }[]
}

/** Everything needed to go on from here: the engine, the calls so far and the answers of the open batch. Plain JSON. */
export interface Checkpoint {
  snapshot: SimSnapshot
  runId: string
  branchId: string
  batch: number
  open: OpenBatch | null
  calls: CallRecord[]
  events: string[]
  diagnostics: Diagnostics
}

export interface RecorderOptions {
  config: ScenarioConfig
  seed?: number
  runId: string
  branchId?: string
  /** Who answers, for the report: `http`, or `in-process:<strategy>`. */
  source: string
  transport: Transport
  clock: Clock
  /** Stop at this simulated time; null = to the end of the scenario. */
  untilS?: number | null
  /** Check the invariants in sweeps only (quicker on a whole day). */
  sweepOnly?: boolean
}

export interface Recorder {
  readonly sim: Simulation
  /** Runs to the end. `stopped`: `stop` or `restore` was called meanwhile. */
  run(): Promise<StopReason | 'stopped'>
  /** Gives up on every open call. What still comes in for them is ignored. */
  stop(): void
  checkpoint(): Checkpoint
  /**
   * Go back (or on) to a checkpoint; call `run` again after it. Only requests without an answer are sent, under the same
   * identity. Going back to before calls that were sent needs another `branchId`: the same name may not ask something else.
   */
  restore(checkpoint: Checkpoint, options?: { branchId?: string }): void
  bundle(): Bundle
}

/** Longest wall time for one call: a timer above 2^31 ms would fire at once. */
export const MAX_TIMEOUT_MS = 600_000

/** The config as the run uses it. Throws for settings that do not fit an outside decision. */
export function externalConfig(config: ScenarioConfig): { config: ScenarioConfig; timeoutMs: number } {
  const point = config.decisions?.points?.shcDispatch
  if (point?.latency) throw new Error('shcDispatch has injected latency or faults: take them out, the service brings its own')
  const timeoutMs = point?.timeoutMs ?? DEFAULT_DECISION_TIMEOUT_MS
  if (!(timeoutMs > 0 && timeoutMs <= MAX_TIMEOUT_MS)) throw new Error(`The timeout of shcDispatch must be above 0 and at most ${MAX_TIMEOUT_MS} ms`)
  const decisions = { ...config.decisions, asyncMode: 'pause' as const, points: { ...config.decisions?.points, shcDispatch: { ...point, timeoutMs } } }
  // as it is read back from the file, so recording and replay start from the same object
  return { config: JSON.parse(JSON.stringify({ ...config, decisions })) as ScenarioConfig, timeoutMs }
}

export const externalSimulation = (config: ScenarioConfig, seed: number | undefined, sweepOnly: boolean): Simulation =>
  createSimulation(config, {}, { seed, asyncMode: 'pause', externalDecisions: [DECISION_POINT], invariants: { perEvent: !sweepOnly } })

const copy = <T>(value: T): T => structuredClone(value)

export function createRecorder(options: RecorderOptions): Recorder {
  const { transport, clock, source, sweepOnly = false, untilS = null } = options
  const { config, timeoutMs } = externalConfig(options.config)
  const sim = externalSimulation(config, options.seed, sweepOnly)
  const start = startRef(sim)
  let { runId } = options
  let branchId = options.branchId ?? 'main'
  let batch = 0
  let open: OpenBatch | null = null
  let calls: CallRecord[] = []
  let events: string[] = []
  let diagnostics: Diagnostics = { wallMs: [], arrivals: [] }
  let stopReason: StopReason | 'stopped' | null = null

  /** Goes up at a stop or restore: callbacks of attempts sent before it are dropped. */
  let generation = 0
  let giveUp = new Set<() => void>()
  let wake: (() => void) | null = null
  let running = false
  /** Every call sent from here, by what names it to the service. */
  const sent = new Map<string, { runId: string; branchId: string }>()
  const nameOf = (run: string, branch: string, correlationId: string): string => JSON.stringify([run, branch, correlationId])

  function send(entry: OpenBatch['calls'][number]): void {
    const { call } = entry
    const sentIn = generation
    const current = () => sentIn === generation
    entry.branchId = branchId
    const { correlationId, batch: inBatch, index, requestSeq, simTimeS, request } = call
    const envelope: RequestEnvelope = { schemaVersion: CONTRACT_VERSION, runId, branchId, correlationId, decisionPoint: DECISION_POINT, decisionVersion: DECISION_VERSION, simTimeS, order: { batch: inBatch, index, requestSeq }, request }
    sent.set(nameOf(runId, branchId, correlationId), { runId, branchId })
    const sentAt = clock.now()
    let answers = 0
    let abort: (() => void) | null = null
    const end = () => {
      cancelTimer()
      giveUp.delete(end)
      abort?.()
    }
    const settle = (outcome: CallOutcome, wallMs: number, abandon: boolean): void => {
      entry.outcome = outcome
      entry.wallMs = wallMs
      cancelTimer()
      giveUp.delete(end)
      if (abandon) abort?.()
      if (open?.calls.every((c) => c.outcome)) wake?.()
    }
    const timeOut = () => settle({ kind: 'timeout', timeoutMs }, timeoutMs, true)
    const cancelTimer = clock.after(timeoutMs, () => {
      if (current() && !entry.outcome) timeOut()
    })
    giveUp.add(end)
    abort = transport(envelope, {
      reply(raw) {
        if (!current()) return
        const afterMs = clock.now() - sentAt
        const first = answers++ === 0
        // on the deadline is too late, also when the timer has not fired yet
        if (!entry.outcome && afterMs >= timeoutMs) timeOut()
        const used = !entry.outcome
        diagnostics.arrivals.push({ correlationId, afterMs, as: used ? 'used' : first ? 'late' : 'duplicate' })
        if (!used) return
        const read = readReply(raw, envelope)
        settle('reply' in read ? { kind: 'reply', reply: read.reply } : { kind: 'failure', ...read.failure }, afterMs, false)
      },
      failure(code, detail) {
        if (!current() || entry.outcome) return
        const afterMs = clock.now() - sentAt
        if (afterMs >= timeoutMs) timeOut()
        else settle({ kind: 'failure', code, detail }, afterMs, false)
      },
    })
    // the transport may have called `stop` or answered too late before it returned
    if (!current() || entry.outcome?.kind === 'timeout') abort()
  }

  function recordNewEvents(): void {
    const log = sim.eventLog()
    for (let i = start.events + events.length; i < log.length; i++) events.push(eventRef(log[i]))
  }

  function abandonOpenCalls(): void {
    generation++
    for (const end of [...giveUp]) end()
    giveUp = new Set()
    wake?.()
    wake = null
  }

  return {
    sim,
    async run() {
      if (running) throw new Error('This recorder is running already')
      if (stopReason === 'stopped') throw new Error('This recorder was stopped: restore a checkpoint to go on')
      running = true
      const mine = generation
      try {
        for (;;) {
          if (!open) {
            const next = nextBatch(sim, batch, untilS)
            if (mine !== generation) return 'stopped'
            recordNewEvents()
            if ('stopped' in next) return (stopReason = next.stopped)
            open = { calls: next.calls.map((call) => ({ call, branchId, wallMs: 0 })) }
          }
          const now: OpenBatch = open
          for (const entry of now.calls) {
            if (!entry.outcome) send(entry)
            if (mine !== generation) return 'stopped'
          }
          if (now.calls.some((c) => !c.outcome)) await new Promise<void>((resolve) => (wake = resolve))
          if (mine !== generation) return 'stopped'
          wake = null
          for (const { call, branchId: sentFor, outcome, wallMs } of now.calls) {
            const consequence = applyOutcome(sim, call, outcome as CallOutcome, wallMs)
            calls.push({ ...call, branchId: sentFor, outcome: outcome as CallOutcome, consequence })
            diagnostics.wallMs.push(wallMs)
            if (sim.status !== 'ready') break
          }
          recordNewEvents()
          open = null
          batch++
          // a stop while the answers went in: the batch is finished first, so a checkpoint is whole
          if (mine !== generation) return 'stopped'
        }
      } catch (err) {
        // leaves no timer or connection behind; only a restore can go on
        if (mine === generation) {
          abandonOpenCalls()
          running = false
          stopReason = 'stopped'
        }
        throw err
      } finally {
        if (mine === generation) running = false
      }
    },
    stop() {
      // a run that came to its end stays whole
      if (stopReason !== null) return
      abandonOpenCalls()
      running = false
      stopReason = 'stopped'
    },
    checkpoint: () => copy({ snapshot: sim.snapshot(), runId, branchId, batch, open, calls, events, diagnostics }),
    restore(checkpoint, restoreOptions) {
      if (checkpoint.snapshot.seed !== sim.seed || JSON.stringify(checkpoint.snapshot.config) !== JSON.stringify(config)) throw new Error('This checkpoint is of another scenario, seed or timeout')
      const branch = restoreOptions?.branchId ?? checkpoint.branchId
      const known = new Set([...checkpoint.calls, ...(checkpoint.open?.calls ?? []).map((c) => ({ ...c.call, branchId: c.branchId }))].map((c) => nameOf(checkpoint.runId, c.branchId, c.correlationId)))
      if ([...sent].some(([name, s]) => s.runId === checkpoint.runId && s.branchId === branch && !known.has(name))) throw new Error(`Branch "${branch}" has gone past this checkpoint: give another branchId`)
      abandonOpenCalls()
      running = false
      const c = copy(checkpoint)
      sim.restore(c.snapshot, { adopt: true })
      ;({ runId, batch, open, calls, events, diagnostics } = c)
      branchId = branch
      stopReason = null
    },
    bundle: () => {
      if (stopReason === null || stopReason === 'stopped') throw new Error('The run has not come to its end: there is nothing whole to save')
      return copy({
        format: BUNDLE_FORMAT,
        formatVersion: BUNDLE_VERSION,
        engineVersion: ENGINE_VERSION,
        contract: { path: DISPATCH_PATH, version: CONTRACT_VERSION, decisionPoint: DECISION_POINT, decisionVersion: DECISION_VERSION, source },
        runId,
        branchId,
        seed: sim.seed,
        config,
        untilS,
        sweepOnly,
        calls,
        start,
        events,
        result: { stopReason, summary: comparableSummary(summarizeRun(sim)) },
        diagnostics,
      })
    },
  }
}
