/**
 * TwinController: the non-reactive run orchestrator on the main thread.
 *
 * - Owns the EngineClient (worker) and the SceneModel (render timelines).
 * - Owns the playback clock: `displayTime` advances with wall time × speed and
 *   never passes the engine horizon (`info.now`) or the scenario end.
 * - While playing, keeps the engine a look-ahead window ahead of the display
 *   (`advance`), so motion segments for the displayed instant are always known.
 *   While paused it does not run ahead.
 * - "Run to…" / runUntil / step run the engine flat out (no rendering while
 *   `busy`) and jump the display to the engine time.
 *
 * The Pinia store mirrors the few fields the UI shows; the dev API calls this.
 */
import type { EventPayloads, EventSubjects, EventType, RunResult } from '../engine'
import type { ScenarioConfig } from '../scenario/types'
import type { SimSnapshot } from '../engine'
import type { BreakpointHit, Checkpoint, Delta, EngineInfo, EventSummary, QueryKind, ReplayResult, WorkerRequest, WorkerRunCondition } from '../worker/protocol'
import type { Breakpoint } from './breakpoints'
import { EngineClient, type EngineResponse } from './engineClient'
import { SceneModel } from './sceneModel'

/** Speed steps (× real time). Pause is separate. */
export const SPEEDS = [1, 2, 5, 10, 30, 60, 120, 300, 600, 1200, 1800, 3600] as const
/** The speeds always on the top bar; the others are in its speed menu. */
export const QUICK_SPEEDS: readonly number[] = [1, 10, 60, 300, 600, 3600]

/** The speed every run start (load, reset, restore) returns to (#157). A rewind keeps the current speed. */
export const DEFAULT_SPEED = 10

/** How far (wall seconds of playback) the engine runs ahead of the display. */
const LOOKAHEAD_WALL_S = 1.5
const MIN_LOOKAHEAD_SIM_S = 5

/** One look-ahead request costs the worker about this much wall time (#251), so a reply never holds it for longer. */
const REQUEST_BUDGET_MS = 150
/** First request's size (sim s) before the engine's rate is known; the next ones grow while a request costs under half the budget. */
const INITIAL_CHUNK_SIM_S = 30
const MIN_CHUNK_SIM_S = 5
/** The engine rate estimate smooths over about this much worker wall time. */
const RATE_SMOOTHING_MS = 1000
/** Items of a reply's delta the model takes per frame (a larger reply is applied over several frames, in order). */
export const APPLY_ITEMS_PER_FRAME = 2000

export interface PlaybackOptions {
  /** Wall clock in ms (the same time base as `tick`); default `performance.now`. */
  now?: () => number
  /** Items of a reply applied per frame. */
  applyItemsPerFrame?: number
}

/** The delta fields that are lists of model changes; the others are read off the whole reply. */
type SlicedField = Exclude<keyof Delta, 'events' | 'eventCounts' | 'breakpoint'>
type SlicedItem<K extends SlicedField> = NonNullable<Delta[K]>[number]
type ItemWeights = { [K in SlicedField]: (item: SlicedItem<K>) => number }

const one = (): number => 1
/**
 * What an item of each sliced field counts for, in the order the fields are applied (each only depends on the ones before
 * it). A new field of `Delta` does not compile until it is listed here, or named above as one that is not sliced.
 */
const ITEM_WEIGHTS: ItemWeights = {
  newContainers: one,
  entities: one,
  bookings: one,
  nextLifts: one,
  motion: (p) => Math.max(1, p.segments.length),
  custody: one,
  reservations: one,
  hatch: one,
}
const SLICED_FIELDS = Object.keys(ITEM_WEIGHTS) as SlicedField[]

/** What a delta counts for against the items allowed per frame. */
export function deltaItems(delta: Delta): number {
  const of = <K extends SlicedField>(field: K): number => ((delta[field] ?? []) as SlicedItem<K>[]).reduce((n, item) => n + ITEM_WEIGHTS[field](item), 0)
  return SLICED_FIELDS.reduce((n, field) => n + of(field), 0)
}

/**
 * Cuts a delta into slices of at most `maxItems` items that, applied in order, give the same model as applying it whole:
 * the fields in the order of `ITEM_WEIGHTS`, each field's own order kept.
 */
export function sliceDelta(delta: Delta, maxItems: number): Delta[] {
  const out: Delta[] = []
  const blank = (): Delta => ({ motion: [], custody: [], entities: [], reservations: [], events: [], eventCounts: {}, breakpoint: null })
  let cur = blank()
  let n = 0
  const flush = (): void => {
    if (n > 0) out.push(cur)
    cur = blank()
    n = 0
  }
  const add = <K extends SlicedField>(field: K): void => {
    for (const item of (delta[field] ?? []) as SlicedItem<K>[]) {
      const w = ITEM_WEIGHTS[field](item)
      if (n > 0 && n + w > maxItems) flush()
      const list = (cur[field] ??= [] as unknown as Delta[K]) as SlicedItem<K>[]
      list.push(item)
      n += w
    }
  }
  for (const field of SLICED_FIELDS) add(field)
  flush()
  return out
}

/** What the controller needs from the engine worker (an in-process fake in tests). */
export interface EngineLink {
  request<T = unknown>(req: WorkerRequest): Promise<EngineResponse<T>>
  dispose(): void
}

export class TwinController {
  model: SceneModel | null = null
  info: EngineInfo | null = null
  displayTime = 0
  speed: number = DEFAULT_SPEED
  paused = true
  /** A flat-out run is in progress (rendering is skipped). */
  busy = false
  private inflight = false
  private lastWall: number | null = null
  private generation = 0
  /** The worker holds a scenario whose scene could not be built, not the one `model` shows (#618). */
  private workerAstray = false
  /** Whether the shown scenario was loaded with strict checks. */
  private strict = false
  /** The breakpoint that paused playback; cleared when playback resumes or a new scenario starts. */
  breakHit: BreakpointHit | null = null
  /** A breakpoint the engine has stopped at but the display has not reached yet (look-ahead). */
  private pendingBreak: BreakpointHit | null = null
  private breakpoints: Breakpoint[] = []
  /** The event the last `runToEvent` stopped at, to go on behind it. */
  private shownEvent: EventSummary | null = null
  /** Sim s per worker wall s, smoothed over about a second of look-ahead requests; null until one has been measured. */
  engineRate: number | null = null
  /** Size (sim s) of the last look-ahead request, and what it cost (ms). */
  private chunk = INITIAL_CHUNK_SIM_S
  /** Slices of replies the model has not taken yet, and the horizon they bring (`info` stays the applied one until they are in). */
  private pendingSlices: Delta[] = []
  private pendingInfo: EngineInfo | null = null
  private readonly now: () => number
  private readonly applyItems: number

  constructor(
    private onDelta: (delta: Delta) => void = () => {},
    private client: EngineLink = new EngineClient(),
    opts: PlaybackOptions = {},
  ) {
    this.now = opts.now ?? (() => performance.now())
    this.applyItems = opts.applyItemsPerFrame ?? APPLY_ITEMS_PER_FRAME
  }

  /**
   * The speed playback really runs at: the chosen speed, or the engine's rate while the display is close behind the horizon
   * and the engine cannot supply the chosen speed (#251). The top bar shows it when it is more than 10 % below the chosen one.
   */
  get achievedSpeed(): number {
    return this.pacedRate() === null ? this.speed : Math.min(this.speed, this.engineRate ?? this.speed)
  }

  /** The display rate the engine's rate and the gap to the horizon allow, or null when pacing does not apply (no cap). */
  private pacedRate(): number | null {
    const est = this.engineRate
    if (est === null || est >= this.speed || !this.info || this.info.status !== 'ready' || this.pendingBreak) return null
    const gap = this.limit - this.displayTime
    const margin = Math.max(1, Math.min(est * 0.5, this.speed * LOOKAHEAD_WALL_S * 0.5))
    const rate = est * (gap / margin)
    return rate < this.speed ? rate : null
  }

  get ended(): boolean {
    return this.info?.status !== 'ready' && this.info !== null && this.displayTime >= this.limit
  }

  /** The furthest time the display may show. */
  private get limit(): number {
    if (!this.info) return 0
    return this.info.endT ?? this.info.now
  }

  private async call<T>(req: WorkerRequest): Promise<EngineResponse<T> | null> {
    const gen = this.generation
    const res = await this.client.request<T>(req)
    if (gen !== this.generation) return null // stale: a new scenario was loaded meanwhile
    this.flushPending()
    if (req.op === 'advance') {
      // A large reply is taken over several frames (`tick`); `info` (the horizon the display may reach) follows the last slice.
      const slices = sliceDelta(res.delta, this.applyItems)
      if (slices.length > 1) {
        this.pendingSlices = slices
        this.pendingInfo = res.info
      } else {
        this.model?.apply(res.delta)
        this.info = res.info
      }
    } else {
      this.model?.apply(res.delta)
      this.info = res.info
    }
    if (res.delta.breakpoint) this.pendingBreak = res.delta.breakpoint
    this.onDelta(res.delta)
    return res
  }

  /** Applies every slice still waiting (before anything that must see the whole model). */
  private flushPending(): void {
    while (this.pendingSlices.length > 0) this.applySlice()
  }

  private applySlice(): void {
    const slice = this.pendingSlices.shift()
    if (slice) this.model?.apply(slice)
    if (this.pendingSlices.length === 0 && this.pendingInfo) {
      this.info = this.pendingInfo
      this.pendingInfo = null
    }
  }

  async load(config: ScenarioConfig, seed: number, strict = false): Promise<void> {
    this.speed = DEFAULT_SPEED
    await this.restart({ op: 'load', config, seed, strict }, config, seed)
  }

  /** Back to t = 0 with the same config and seed. */
  async reset(): Promise<void> {
    if (!this.model) throw new Error('No scenario loaded')
    this.speed = DEFAULT_SPEED
    await this.restart({ op: 'reset' }, this.model.config, this.model.seed)
  }

  /** Resume from a snapshot of this engine version: the display starts at the snapshot's sim time, paused. Returns whether the replay matched. */
  async restore(snapshot: SimSnapshot, strict = false): Promise<boolean> {
    this.speed = DEFAULT_SPEED
    const res = await this.restart({ op: 'restore', snapshot, strict }, snapshot.config, snapshot.seed)
    this.displayTime = Math.min(snapshot.state.now, this.limit)
    return res?.hashMatched ?? false
  }

  /** Jump back to a rewind point of the loaded scenario (paused there); running on reproduces the original run. */
  async rewind(point: Checkpoint): Promise<boolean> {
    if (!this.model) throw new Error('No scenario loaded')
    const res = await this.restart({ op: 'rewind', events: point.events, hash: point.hash }, this.model.config, this.model.seed)
    this.displayTime = Math.min(point.t, this.limit)
    return res?.hashMatched ?? false
  }

  /** Automatic rewind points every `seconds` of sim time; applies from the next load, reset, restore or rewind. */
  async setCheckpointInterval(seconds: number): Promise<void> {
    await this.client.request({ op: 'setCheckpointInterval', seconds })
  }

  private async restart(req: WorkerRequest, config: ScenarioConfig, seed: number): Promise<ReplayResult | null> {
    this.generation++
    this.inflight = false
    this.busy = false
    this.paused = true
    this.breakHit = null
    this.pendingBreak = null
    this.shownEvent = null
    this.pendingSlices = []
    this.pendingInfo = null
    this.engineRate = null
    this.chunk = INITIAL_CHUNK_SIM_S
    this.displayTime = 0
    this.info = null
    // a load whose scene could not be built left the worker on that scenario: put it back on the one this scene shows
    if (this.workerAstray && (req.op === 'reset' || req.op === 'rewind'))
      this.client.request({ op: 'load', config, seed, strict: this.strict }).catch(() => {}) // the request behind it fails too, and says so
    // The worker sets up its engine while this thread builds the scene (#618): the reply is taken after both.
    const reply = this.call<ReplayResult | null>(req)
    try {
      this.model = new SceneModel(config, seed)
    } catch (err) {
      this.workerAstray = true
      this.generation++ // the reply belongs to a scene that does not exist
      reply.catch(() => {})
      throw err
    }
    this.workerAstray = false
    if (req.op === 'load' || req.op === 'restore') this.strict = req.strict ?? false
    return (await reply)?.result ?? null
  }

  /** Advance the playback clock; call once per animation frame. */
  tick(wallMs: number): void {
    const dt = this.lastWall === null ? 0 : Math.max(0, (wallMs - this.lastWall) / 1000)
    this.lastWall = wallMs
    if (!this.model || !this.info || this.busy) return
    // one frame's share of a large reply; the horizon moves on when its last slice is in
    if (this.pendingSlices.length > 0) this.applySlice()
    if (!this.paused) {
      const cap = this.pacedRate()
      const rate = cap === null ? this.speed : Math.min(this.speed, cap)
      this.displayTime = Math.min(this.displayTime + dt * rate, this.limit)
    }
    const lookahead = Math.max(MIN_LOOKAHEAD_SIM_S, this.speed * LOOKAHEAD_WALL_S)
    // Look ahead only while playing: when paused, the engine stays at the displayed
    // time, so dev-API queries and the scene describe the same instant.
    this.settleBreak()
    if (!this.paused && !this.pendingBreak && !this.inflight && this.pendingSlices.length === 0 && this.info.status === 'ready' && this.info.now < this.displayTime + lookahead) {
      this.lookAhead(this.displayTime + lookahead)
    }
    this.model.prune(this.displayTime)
  }

  /** One look-ahead request toward `target`, no bigger than the worker can serve in about REQUEST_BUDGET_MS (#251). */
  private lookAhead(target: number): void {
    const from = this.info!.now
    const size = Math.max(MIN_CHUNK_SIM_S, this.chunk)
    const limited = target - from > size
    const to = limited ? from + size : target
    this.inflight = true
    const gen = this.generation
    const sent = this.now()
    void this.call({ op: 'advance', to })
      .then((res) => {
        if (!res || gen !== this.generation) return
        // the worker's own time when it reports it: the round trip also holds the main thread's frame latency
        const cost = Math.max(1, res.workMs ?? this.now() - sent)
        const advanced = Math.max(0, res.info.now - from)
        if (limited && advanced > 0) {
          const r = (advanced / cost) * 1000
          const w = 1 - Math.exp(-cost / RATE_SMOOTHING_MS)
          this.engineRate = this.engineRate === null ? r : this.engineRate + w * (r - this.engineRate)
          const fit = (this.engineRate * REQUEST_BUDGET_MS) / 1000
          this.chunk = cost < REQUEST_BUDGET_MS / 2 ? Math.max(fit, size * 2) : fit
        }
      })
      .catch((err: unknown) => console.error('Terminal Twin: advance failed', err))
      .finally(() => {
        if (gen === this.generation) this.inflight = false
      })
  }

  /** Pause when the display reaches the event the engine stopped at for a breakpoint. */
  private settleBreak(): void {
    const hit = this.pendingBreak
    if (!hit || this.displayTime < hit.event.t) return
    this.pendingBreak = null
    this.breakHit = hit
    this.paused = true
  }

  /** Replace the breakpoints (the engine worker keeps them across resets). */
  async setBreakpoints(list: Breakpoint[]): Promise<void> {
    this.breakpoints = list.map((b) => ({ ...b }))
    if (this.pendingBreak && !this.breakpoints.some((b) => b.id === this.pendingBreak?.breakpointId)) this.pendingBreak = null
    await this.call({ op: 'setBreakpoints', breakpoints: this.breakpoints })
  }

  setSpeed(speed: number): void {
    this.speed = speed
    this.paused = false
    this.breakHit = null
  }

  pause(): void {
    this.paused = true
  }

  play(): void {
    this.paused = false
    this.breakHit = null
  }

  private async flatOut<T>(req: WorkerRequest, displayAt: (info: EngineInfo, result: T) => number): Promise<T> {
    this.busy = true
    try {
      const res = await this.call<T>(req)
      if (!res) throw new Error('Scenario was replaced during the run')
      this.displayTime = Math.max(this.displayTime, Math.min(displayAt(res.info, res.result), this.limit))
      this.settleBreak()
      return res.result
    } finally {
      this.busy = false
    }
  }

  /** "Run to…": run flat out to sim time `time`, then resume at the current speed. */
  async runTo(time: number): Promise<RunResult> {
    if (!this.info) throw new Error('No scenario loaded')
    this.breakHit = null
    this.pendingBreak = null
    if (time <= this.displayTime) throw new Error('Run to: pick a time after the current sim time')
    return this.flatOut<RunResult>({ op: 'run', condition: { time } }, () => time)
  }

  /** "Run to… next vessel departure": run flat out until the next `VesselDeparted`, then resume at the current speed. */
  async runToNextDeparture(): Promise<RunResult> {
    if (!this.info) throw new Error('No scenario loaded')
    this.breakHit = null
    this.pendingBreak = null
    return this.flatOut<RunResult>({ op: 'run', condition: { eventType: 'VesselDeparted' } }, (info) => info.now)
  }

  /**
   * "Run to… next <event>" (#643): show the next event of a type after the displayed time, paused. Null when a breakpoint
   * (then `breakHit` is set) or the end of the run came first.
   */
  async runToEvent(type: EventType): Promise<EventSummary | null> {
    if (!this.info) throw new Error('No scenario loaded')
    this.paused = true
    this.breakHit = null
    this.pendingBreak = null
    const eventId = this.shownEvent?.t === this.displayTime ? this.shownEvent.id : null
    let found: EventSummary | null = null
    // the engine may already be past the event, or past the breakpoint it stands at: show that instant, not the engine's
    await this.flatOut<EventSummary | null>({ op: 'runToEvent', type, after: { t: this.displayTime, eventId } }, (info, result) => (found = result)?.t ?? this.pendingBreak?.event.t ?? info.now)
    this.shownEvent = found
    return found
  }

  /** Dev API: run flat out until a condition, then pause at the engine time. */
  async runUntil(condition: WorkerRunCondition = {}): Promise<RunResult> {
    this.paused = true
    this.breakHit = null
    this.pendingBreak = null
    return this.flatOut<RunResult>({ op: 'run', condition }, (info) => info.now)
  }

  /** Process the next engine event and show its time (pauses playback). */
  async step(): Promise<EventSummary | null> {
    this.paused = true
    this.breakHit = null
    this.pendingBreak = null
    return this.flatOut<EventSummary | null>({ op: 'step' }, (info) => info.now)
  }

  async query<T = unknown>(kind: QueryKind, id?: string, at?: number): Promise<T> {
    const res = await this.call<T>({ op: 'query', kind, id, at })
    if (!res) throw new Error('Scenario was replaced during the query')
    return res.result
  }

  async inject<K extends EventType>(type: K, at: number, subjects: EventSubjects, payload: EventPayloads[K]): Promise<EventSummary> {
    const res = await this.call<EventSummary>({ op: 'inject', type, at, subjects, payload })
    if (!res) throw new Error('Scenario was replaced during inject')
    return res.result
  }

  async passthrough<T>(req: WorkerRequest): Promise<T> {
    const res = await this.call<T>(req)
    if (!res) throw new Error('Scenario was replaced during the request')
    return res.result
  }

  dispose(): void {
    this.generation++
    this.client.dispose()
  }
}
