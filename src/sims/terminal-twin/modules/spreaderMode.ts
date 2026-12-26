/**
 * The spreader mode rule shared by the STS, ASC and SHC renderers (#142): what a spreader's length and twin-lock
 * state should be for the load it holds. Pure, so it is unit-tested without a scene.
 *
 * A single 20 ft box takes the short spreader; a 40 ft, 40 ft high cube or 45 ft box takes the long one; two boxes
 * at once (twin-20) take the long spreader with its twin locks, but only on a machine that can carry two 20s
 * (`canTwin`). An empty spreader takes the length of its next lift once that is known (`SpreaderMotion`), and keeps the
 * length of its last load until then.
 */
export type SpreaderMode = '20' | '40' | 'twin-20'

/** What a machine holds this frame: the box count and the size of the box (or of the last box when several). */
export interface SpreaderLoad {
  count: number
  size: string
}

/** ISO 1161 twist-lock casting spacing along the box (m): the distance between the two end pairs of locks. */
export const CASTING_SPACING_M = { short: 5.853, long: 11.985 } as const

/** The mode for a load. `previous` is what the spreader showed last (empty keeps it, default 40). */
export function spreaderModeFor(load: SpreaderLoad | undefined, opts: { canTwin: boolean; previous?: SpreaderMode }): SpreaderMode {
  if (!load || load.count <= 0) return opts.previous ?? '40'
  if (load.count > 1 && opts.canTwin) return 'twin-20'
  return load.size === '20' ? '20' : '40'
}

/** Length of the spreader's lock pattern for a mode (m): short for a single 20, long otherwise. */
export function spreaderLengthM(mode: SpreaderMode): number {
  return mode === '20' ? CASTING_SPACING_M.short : CASTING_SPACING_M.long
}

/** Scale of the long-axis dimension of a 40 ft spreader model that gives a lock pattern of `lengthM`. */
export function spreaderLengthRatio(lengthM: number): number {
  return lengthM / CASTING_SPACING_M.long
}

/** How far a spreader is extended: 0 at 20 ft, 1 at 40 ft. */
export function spreaderExtension(lengthM: number): number {
  return (lengthM - CASTING_SPACING_M.short) / (CASTING_SPACING_M.long - CASTING_SPACING_M.short)
}

/** [A] How fast a spreader changes its length (m/s, both ends together): 20 ft to 40 ft takes about 14 s. */
export const TELESCOPE_MPS = 0.45
/** [A] How long the twin-20 centre locks take to drop or retract (s). */
export const TWIN_LOCKS_S = 4
/** Share of the travel time spent speeding up, and again slowing down. */
const RAMP = 0.12

/** Travel done (0 to 1) after a share `p` of the travel time: constant speed with a short ramp at each end. */
function ramped(p: number): number {
  if (p <= 0) return 0
  if (p >= 1) return 1
  const v = 1 / (1 - RAMP)
  if (p < RAMP) return (v * p * p) / (2 * RAMP)
  if (p > 1 - RAMP) return 1 - (v * (1 - p) * (1 - p)) / (2 * RAMP)
  return v * (p - RAMP / 2)
}

/** A spreader's shape as drawn: the length of its lock pattern (m) and how far the twin-20 centre locks are down (0 to 1). */
export interface SpreaderShape {
  mode: SpreaderMode
  lengthM: number
  twin: number
}

const shapeOf = (mode: SpreaderMode): SpreaderShape => ({ mode, lengthM: spreaderLengthM(mode), twin: mode === 'twin-20' ? 1 : 0 })

/**
 * The spreaders of one equipment kind in motion. A spreader that holds a box has exactly that box's shape. An empty one
 * takes the shape of its next lift as soon as that lift is known, sliding there at `TELESCOPE_MPS` of sim time, so it is
 * the right length before it comes down on the box; with no next lift it stays as it is. The slide counts from the time the
 * lift was given (`next.t`), not from the first frame that shows it, so fast playback and jumps ahead draw the same thing.
 */
export class SpreaderMotion {
  private readonly slides = new Map<string, { from: SpreaderShape; to: SpreaderShape; t0: number; durationS: number; seenT: number }>()

  constructor(private readonly opts: { canTwin: boolean }) {}

  at(id: string, t: number, load: SpreaderLoad | undefined, next?: SpreaderLoad & { t: number }): SpreaderShape {
    const held = load !== undefined && load.count > 0
    const slide = this.slides.get(id)
    const mode = spreaderModeFor(held ? load : next, { canTwin: this.opts.canTwin, previous: slide?.to.mode })
    if (!slide || held || t < slide.seenT) {
      // holding a box, first seen, or the clock went back: no slide to show
      const to = shapeOf(mode)
      this.slides.set(id, { from: to, to, t0: t, durationS: 0, seenT: t })
      return to
    }
    if (mode !== slide.to.mode) {
      const t0 = Math.min(t, Math.max(next?.t ?? t, slide.seenT))
      const from = shapeAt(slide, t0)
      const to = shapeOf(mode)
      const durationS = Math.max(Math.abs(to.lengthM - from.lengthM) / TELESCOPE_MPS, Math.abs(to.twin - from.twin) * TWIN_LOCKS_S)
      const turned = { from, to, t0, durationS, seenT: t }
      this.slides.set(id, turned)
      return shapeAt(turned, t)
    }
    slide.seenT = t
    return shapeAt(slide, t)
  }
}

function shapeAt(slide: { from: SpreaderShape; to: SpreaderShape; t0: number; durationS: number }, t: number): SpreaderShape {
  const { from, to } = slide
  const done = slide.durationS > 0 ? ramped((t - slide.t0) / slide.durationS) : 1
  if (done >= 1) return to
  return { mode: to.mode, lengthM: from.lengthM + (to.lengthM - from.lengthM) * done, twin: from.twin + (to.twin - from.twin) * done }
}
