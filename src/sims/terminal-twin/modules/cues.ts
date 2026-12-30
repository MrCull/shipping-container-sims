/**
 * Cues (TT-21): moments worth a sound or a banner, taken from engine events and
 * released when the DISPLAY clock reaches them (the engine runs ahead of the
 * display while playing). Pure TS: the store feeds it, the sound player and the
 * departure banner consume it.
 */
import type { EventSummary } from '../worker/protocol'

/** `departed` makes no sound: it only carries the departure banner. */
export type CueKind = 'landed' | 'horn' | 'departed' | 'complete'
export interface Cue {
  t: number
  kind: CueKind
  vesselId?: string
  /** horn: the ship is casting off (departure wash), not arriving. */
  leaving?: boolean
  /** A banner goes with this cue. */
  banner?: 'departure' | 'complete'
}

/** A vessel coming in to her berth: when mooring started and when she is alongside (sim s). */
export interface Berthing {
  vesselId: string
  startS: number
  alongsideS: number
}

/** The berthing horn sounds this long before she is alongside, in seconds the player hears, whatever the speed. */
export const HORN_LEAD_S = 5

/** The cue an event makes, or null. The berthing horn comes from `CuePlanner.arrivals`: no event marks the moment. */
export function cueFor(e: EventSummary): Cue | null {
  const vesselId = e.subjects.vessels?.[0]
  switch (e.type) {
    case 'StsGrounded':
    case 'StsLoaded':
      return { t: e.t, kind: 'landed' }
    case 'VesselArrived': // in the bay; she sounds again just before berthing (`CuePlanner.arrivals`)
      return { t: e.t, kind: 'horn', vesselId }
    case 'VesselWorkComplete': // she casts off now and is out in the bay by `VesselDeparted`
      return { t: e.t, kind: 'horn', vesselId, leaving: true }
    case 'VesselDeparted':
      return { t: e.t, kind: 'departed', vesselId, banner: 'departure' }
    case 'ScenarioEnded':
      return { t: e.t, kind: 'complete', banner: 'complete' }
    default:
      return null
  }
}

const MAX_PENDING = 2000

/** A cue from before this is long past: the display jumped over it. */
const staleTime = (displayTime: number, speed: number): number => displayTime - Math.max(5, speed * 0.5)

export class CuePlanner {
  private pending: Cue[] = []
  private seen = new Set<number>()
  /** Vessels whose berthing horn is settled (sounded, or too long ago). */
  private arrived = new Set<string>()

  ingest(events: readonly EventSummary[]): void {
    for (const e of events) {
      if (this.seen.has(e.id)) continue
      const cue = cueFor(e)
      if (!cue) continue
      this.seen.add(e.id)
      this.pending.push(cue)
    }
    if (this.pending.length > MAX_PENDING) this.pending.splice(0, this.pending.length - MAX_PENDING)
    if (this.seen.size > 4 * MAX_PENDING) this.seen = new Set(this.seen)
  }

  /**
   * Cues now due at `displayTime`. A cue that is long past (the display jumped,
   * e.g. Run to…) is dropped, except the scenario-complete one.
   */
  drain(displayTime: number, speed: number): Cue[] {
    const staleBefore = staleTime(displayTime, speed)
    const due: Cue[] = []
    const keep: Cue[] = []
    for (const c of this.pending) {
      if (c.t > displayTime) keep.push(c)
      else if (c.t >= staleBefore || c.kind === 'complete') due.push(c)
    }
    this.pending = keep
    due.sort((a, b) => a.t - b.t)
    return due
  }

  /**
   * Horns of the vessels now `HORN_LEAD_S` from their berths, once each. A berthing long past (the display jumped)
   * makes none. Above about x120 the whole approach is shorter than that, and the horn sounds as she sets out.
   */
  arrivals(berthings: readonly Berthing[], displayTime: number, speed: number): Cue[] {
    const due: Cue[] = []
    for (const b of berthings) {
      if (this.arrived.has(b.vesselId) || displayTime < Math.max(b.startS, b.alongsideS - HORN_LEAD_S * speed)) continue
      this.arrived.add(b.vesselId)
      if (b.alongsideS >= staleTime(displayTime, speed)) due.push({ t: displayTime, kind: 'horn', vesselId: b.vesselId })
    }
    return due
  }

  reset(): void {
    this.pending = []
    this.seen.clear()
    this.arrived.clear()
  }
}

/** Minimum real-time gap (ms) between two sounds of one kind at a playback speed. */
export function minGapMs(kind: CueKind, speed: number): number {
  if (kind === 'complete') return 0
  if (kind === 'horn') return speed <= 60 ? 3000 : 12000
  return speed <= 10 ? 150 : speed <= 60 ? 600 : 2500
}

/** Real-time throttle for sound effects: one instance per player. */
export class SoundThrottle {
  private last = new Map<CueKind, number>()

  allow(kind: CueKind, speed: number, nowMs: number): boolean {
    const prev = this.last.get(kind)
    if (prev !== undefined && nowMs - prev < minGapMs(kind, speed)) return false
    this.last.set(kind, nowMs)
    return true
  }

  reset(): void {
    this.last.clear()
  }
}
