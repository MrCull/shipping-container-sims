/**
 * Waiting yard crane jobs over time, and when an arm is back to normal (#664). A queue is a step line: a value holds from
 * its time to the next one. Only the last state of a second counts, so a queue that fills and empties at one moment is
 * never seen. Pure.
 */
export interface QueueStep {
  t: number
  /** Jobs no crane works on. */
  n: number
}

/** The line at a moment; 0 before it starts. */
export function valueAt(line: readonly QueueStep[], t: number): number {
  let n = 0
  for (const s of line) {
    if (s.t > t) break
    n = s.n
  }
  return n
}

/** At most this many jobs more than the undisturbed run … */
export const RECOVERY_JOBS = 2
/** … for this long without a break (s). Both are trial values. */
export const RECOVERY_HOLD_S = 600

/** Pieces of [from, to) in which both lines hold still. */
function pieces(a: readonly QueueStep[], b: readonly QueueStep[], from: number, to: number): { from: number; to: number; gap: number }[] {
  const out: { from: number; to: number; gap: number }[] = []
  let [i, k] = [0, 0]
  for (let t = from; t < to; ) {
    while (i + 1 < a.length && a[i + 1].t <= t) i++
    while (k + 1 < b.length && b[k + 1].t <= t) k++
    const next = Math.min(to, a[i + 1]?.t ?? to, b[k + 1]?.t ?? to)
    out.push({ from: t, to: next, gap: (b[k]?.n ?? 0) - (a[i]?.n ?? 0) })
    t = next
  }
  return out
}

/** Σ max(0, branch − A) × time over [from, to), in job-seconds. */
export const excessJobSeconds = (a: readonly QueueStep[], branch: readonly QueueStep[], from: number, to: number): number =>
  pieces(a, branch, from, to).reduce((sum, p) => sum + Math.max(0, p.gap) * (p.to - p.from), 0)

/** Seconds from the repair until the queue has stayed near the undisturbed run's for the whole hold; null when that is not seen before `to`. */
export function queueRecoveryS(a: readonly QueueStep[], branch: readonly QueueStep[], repairedAt: number, to: number): number | null {
  let since: number | null = null
  for (const p of pieces(a, branch, repairedAt, to)) {
    if (p.gap > RECOVERY_JOBS) since = null
    else {
      since ??= p.from
      if (p.to - since >= RECOVERY_HOLD_S) return since + RECOVERY_HOLD_S - repairedAt
    }
  }
  return null
}
