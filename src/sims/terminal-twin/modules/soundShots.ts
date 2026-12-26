/**
 * Sound shots (#129): short moments (twistlock clunk, landing thud, air brake) as mixer sources. The scene model reports
 * the moments in the display-time window since the last frame; each becomes a source that stays for a wall-clock beat,
 * long enough for the mixer to start its one-shot voice, whatever the playback speed. No state beyond that, no audio.
 */
import type { SoundShot } from './sceneModel'
import type { SoundSource } from './soundMixer'

/** How long (wall ms) a moment stays a source: a few frames, so the voice is always started. */
export const SHOT_MS = 300
/** A frame spanning more display seconds than this is a seek, not playback: its moments are not heard. */
const JUMP_S = 120

interface Active {
  source: SoundSource
  until: number
}

export class ShotTracker {
  private lastT: number | null = null
  private active = new Map<string, Active>()

  /** Appends this frame's shot sources to `out`. `live` is false while the sim clock is paused. */
  update(model: { shotsBetween(t0: number, t1: number): SoundShot[] }, t: number, live: boolean, nowMs: number, out: SoundSource[]): void {
    const prev = this.lastT
    this.lastT = live ? t : null
    if (live && prev !== null && t >= prev && t - prev <= JUMP_S) {
      for (const s of model.shotsBetween(prev, t)) {
        // Coalesce rapid lock changes during fast playback, independently of impacts and warnings.
        const kind = s.motion === 'locking' || s.motion === 'unlocking' ? 'lock' : s.motion
        this.active.set(`${kind}:${s.machine}:${s.id}`, {
          source: { id: s.id, machine: s.machine, x: s.x, y: s.y, z: s.z, motion: s.motion },
          until: nowMs + SHOT_MS,
        })
      }
    }
    for (const [key, a] of this.active) {
      if (!live || a.until < nowMs) this.active.delete(key)
      else out.push(a.source)
    }
  }
}

/** Quiet wall time (ms) between two gulls: at least this, and up to `GULL_SPREAD_MS` more. */
export const GULL_GAP_MS = 50_000
export const GULL_SPREAD_MS = 100_000

/** An occasional gull over the harbour, on the wall clock so a fast run does not fill the air with them. */
export class GullCalls {
  private nextAt: number | null = null

  constructor(private random: () => number = Math.random) {}

  /** Appends the gull calling now, if any, to `out`. */
  update(nowMs: number, out: SoundSource[]): void {
    this.nextAt ??= nowMs + this.gap() / 2 // the first one comes sooner
    if (nowMs < this.nextAt) return
    if (nowMs >= this.nextAt + SHOT_MS) {
      // also after a hidden tab: no gull for the time away
      this.nextAt = nowMs + this.gap()
      this.source = null
      return
    }
    this.source ??= { id: 'gull', machine: 'gull', x: 0, y: 0, z: 0, motion: this.random() < 0.35 ? 'calling' : 'crying' }
    out.push(this.source)
  }

  private source: SoundSource | null = null

  private gap(): number {
    return GULL_GAP_MS + this.random() * GULL_SPREAD_MS
  }
}
