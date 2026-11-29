/** Lock & Load engine types: level data, actions, state, events and the `Shift` seam. Pure types, no runtime. */

/** The handling profile: one versioned object, so personal bests and recorded inputs name the feel they used. */
export interface HandlingProfile {
  version: number
  /** Trolley top speed (m/s) and acceleration (m/s2). */
  trolleySpeed: number
  trolleyAccel: number
  /** Hoist top speed loaded and empty (m/s), and acceleration (m/s2). */
  hoistLoaded: number
  hoistEmpty: number
  hoistAccel: number
  /** Game gravity for the swing (m/s2), angular damping (1/s), swing coupling to trolley acceleration. */
  gravity: number
  damping: number
  coupling: number
}

export type BoxKind = 'std' | 'reefer' | 'hazard' | 'hot'
/** Box length class (ft): a 40 ft bay holds one 40 ft box or two 20 ft boxes end to end (LL12). */
export type BoxSize = 20 | 40
/** Which half of a 40 ft bay a 20 ft box takes: fore or aft (along the quay; the crane lines up on it itself). */
export type BayEnd = 'fore' | 'aft'
/** A box on a truck or the spreader. `size` absent is a 40 ft box. */
export interface Box {
  kind: BoxKind
  size?: BoxSize
}
/** A 20 ft box on deck: its row, tier index (0 is tier 82) and end. */
export interface Twenty {
  row: number
  tier: number
  end: BayEnd
}
/** The telescoping spreader: its length (ft) and a telescope move in progress (`left` seconds to `to`). */
export interface SpreaderState {
  length: BoxSize
  telescope: { to: BoxSize; left: number } | null
}
export type Medal = 'bronze' | 'silver' | 'gold' | 'master'

/**
 * A job the level asks for, in the order the player does them. `attached`: the box already hangs from the spreader.
 * `truck`: a truck brings the box into the lane under the crane; the player locks on, lifts it clear and lands it in
 * `target`. `deck` (discharge, LL4): the box is the one at `tier` in row `target`; it is locked only once it is the
 * top of its row (top tier first) and lands on the empty chassis of the truck waiting in the lane.
 */
export interface Job {
  from: 'attached' | 'truck' | 'deck'
  kind: BoxKind
  /** Row index (0..5) of the target cell in the working bay (for `deck`, the row the box is lifted from). */
  target: number
  /** For `attached`: where the box hangs at the start, its centre x and underside y (m). */
  start?: { x: number; bottom: number }
  /** For a `hot` box: the bonus timer (s), started when the box is locked on. */
  hot?: number
  /** For `deck`: the tier index (0 is tier 82) of the box to discharge; by default the top of the row. */
  tier?: number
  /** Box length (LL12): 20 ft boxes land in a 20 ft position at `end` of the target row; absent is 40 ft. Loading
   * jobs only (`attached` or `truck`). */
  size?: BoxSize
  end?: BayEnd
}

/** The truck lane under the crane: one truck at a time. `z` is its distance along the quay from the crane (0 is
 * parked under it; it arrives from +z and leaves towards -z). `box` is the box on its chassis. */
export interface TruckState {
  phase: 'none' | 'arrive' | 'parked' | 'leave' | 'gone'
  z: number
  box: Box | null
}

export interface LevelData {
  n: number
  name: string
  /** Only the hoist works (trolley input ignored). */
  hoistOnly: boolean
  /** Stack heights per row index at the start. */
  bay: number[]
  /** 20 ft boxes already on deck at the start (each also counted in `bay`). */
  twenties?: Twenty[]
  jobs: Job[]
  /** Medal times (s): at or under each wins it. Set from `reference` by `medalsFrom` (modules/levels.ts). */
  medals: { master: number; gold: number; silver: number }
  /** B: the expert autopilot's clean time (s) on a stock crane (LL8), the reference the medal times come from. */
  reference: number
}

/** Axis input: `trolley` +1 is waterside, `hoist` +1 is up. Both in -1..1. `auto` starts a travel-height
 * (flick up) or approach-height (flick down) hoist move; `pause` holds the clock and the state. */
export type ShiftAction =
  | { type: 'input'; trolley: number; hoist: number }
  | { type: 'lock' }
  | { type: 'auto'; target: AutoTarget }
  | { type: 'pause'; paused: boolean }

/** Travel height (flick up) or approach height (flick down). */
export type AutoTarget = 'travel' | 'approach'

export type RejectionCode = 'done' | 'not-seated' | 'not-target' | 'busy' | 'nothing-to-lock' | 'paused' | 'no-target' | 'not-top' | 'spreader' | 'not-supported'
export interface Rejection {
  code: RejectionCode
  message: string
}

/** What the load (or the empty spreader) rests on. */
export interface Rest {
  kind: 'stack' | 'deck' | 'ground' | 'truck'
  /** Row index of the cell under the box, or null when not over a cell. */
  row: number | null
  /** Seated: within the tolerance of the cell. */
  seated: boolean
  /** Box centre minus cell centre (m). */
  offset: number
}

export interface LevelResult {
  level: number
  time: number
  medal: Medal
  contacts: number
  hardImpacts: number
  perfects: number
}

/** The run's coins and streaks (LL7), folded from the events by `scoreEvent` in modules/scoring.ts. */
export interface ScoreState {
  /** Net coins earned this run (claims included); medal payouts are settled against the save at the end. */
  coins: number
  earned: { moves: number; streak: number; perfect: number; bonus: number; claims: number }
  /** Clean moves in a row (a contact, drag or hard impact breaks it); the music builds on it. */
  cleanStreak: number
  bestStreak: number
  /** Perfects in a row (a contact or a move that is not Perfect breaks it). */
  perfectChain: number
  /** The level timer at each completed move. */
  splits: number[]
  /** The awards of the latest paying event (several when they fire in one step), and the sim time it fired. */
  lastAwards: { kind: keyof ScoreState['earned']; amount: number; detail?: string }[]
  awardAt: number | null
  /** The load's last landing speed in the current move (m/s), for the soft reefer bonus. */
  lastLandingSpeed: number | null
}

export interface ShiftState {
  level: number
  /** Sim time since the shift was created, and the level timer (starts on the first input). */
  time: number
  levelTime: number
  running: boolean
  done: boolean
  /** Paused: `tick` advances nothing and input is released. */
  paused: boolean
  /** Trolley position and speed. */
  trolleyX: number
  trolleyV: number
  /** Rope length and its rate (positive = paying out, lowering). */
  rope: number
  ropeV: number
  /** Swing angle (rad, + towards waterside) and its rate. */
  swing: number
  swingV: number
  /** Derived: the box (or spreader) centre x, the headblock y and the underside y. */
  loadX: number
  headblockY: number
  bottomY: number
  load: Box | null
  rest: Rest | null
  /** A lock or unlock in progress, and the seconds left. */
  twistlock: { action: 'lock' | 'unlock'; left: number } | null
  /** Stack heights per row in the working bay (a tier holding one 20 ft box counts). */
  bay: number[]
  /** The 20 ft boxes on deck (LL12). */
  twenties: Twenty[]
  /** The telescoping spreader (LL12): it telescopes itself to the next box's length while empty. */
  spreader: SpreaderState
  jobIndex: number
  moves: number
  contacts: number
  hardImpacts: number
  perfects: number
  /** The last landing of the current move. */
  landing: { speed: number; offset: number } | null
  result: LevelResult | null
  /** Current axis input. */
  input: { trolley: number; hoist: number }
  /** An automatic hoist move in progress and the rope length it ends at; manual hoist input cancels it. */
  auto: { target: AutoTarget; rope: number } | null
  /** The truck lane. */
  truck: TruckState
  /** A hot box's bonus seconds left: set on lock, runs down only while it is carried, null otherwise. */
  hotLeft: number | null
  /** Sim time the load first swung far on a long rope (the one-time "lift higher" hint), or null. */
  swingHintAt: number | null
  /** Coins, clean streak, Perfect chain and splits for this run (LL7). */
  score: ScoreState
}

/** The event vocabulary. `truckArrived`: a truck parks under the crane; `truckLeft`: it starts to drive off (its
 * box was lifted clear, or a discharged box was unlocked on it and the spreader lifted clear). `unlock` has `row`
 * null when the box was released onto a truck (discharge). `moveComplete` carries `hotOnTime` for a hot box. */
export type ShiftEvent =
  | { type: 'lock'; t: number; row: number | null }
  | { type: 'unlock'; t: number; row: number | null }
  | { type: 'landed'; t: number; speed: number; offset: number; seated: boolean }
  | { type: 'contact'; t: number; speed: number }
  | { type: 'hardImpact'; t: number; speed: number }
  | { type: 'drag'; t: number }
  | { type: 'perfect'; t: number; chain: number }
  | { type: 'moveComplete'; t: number; move: number; clean: boolean; perfect: boolean; kind: BoxKind; hotOnTime?: boolean }
  | { type: 'levelComplete'; t: number; result: LevelResult }
  | { type: 'truckArrived'; t: number }
  | { type: 'truckLeft'; t: number }

export type DispatchResult = { ok: true; state: ShiftState } | { ok: false; state: ShiftState; rejection: Rejection }

/** Everything needed to replay a run: seed, profile version, upgrades and the input stream by fixed step. */
export interface InputRecord {
  level: number
  seed: number
  profileVersion: number
  upgrades: string[]
  inputs: { step: number; action: ShiftAction }[]
}

export interface Shift {
  readonly state: ShiftState
  dispatch(action: ShiftAction): DispatchResult
  /** Advance one fixed step of `dt` seconds (the caller injects it; the game uses `STEP_S`, 120 Hz). */
  tick(dt: number): ShiftState
  readonly events: readonly ShiftEvent[]
  onEvent(listener: (event: ShiftEvent) => void): () => void
  readonly record: InputRecord
}
