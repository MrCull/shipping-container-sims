/** The period and the hours that every machine page counts over, and the little sums they share. Pure. */

/** Comparisons between machines look back this far (less before that much time has passed). */
export const PERIOD_S = 7200
/** Bars of the "boxes each hour" chart. */
export const MAX_HOURS = 8

/** Boxes an hour of a stretch of time. */
export const perHour = (boxes: number, s: number): number => (s > 0 ? (boxes * 3600) / s : 0)

/** The last whole hours before `nowS` (fewer early in the run), oldest first. */
export function lastHours(nowS: number): { fromS: number; toS: number }[] {
  const hours = Math.max(1, Math.min(MAX_HOURS, Math.floor(nowS / 3600)))
  return Array.from({ length: hours }, (_, i) => ({ fromS: Math.max(0, nowS - (hours - i) * 3600), toS: nowS - (hours - 1 - i) * 3600 }))
}

/** The hours of several machines added up; null for an hour in which none had work. */
export const addHours = (machines: readonly { hourly: (number | null)[] }[]): (number | null)[] =>
  (machines[0]?.hourly ?? []).map((_, i) => machines.reduce<number | null>((n, m) => (m.hourly[i] === null ? n : (n ?? 0) + m.hourly[i]), null))

/** `Array.findLast`, which the app's TypeScript target does not have yet. */
export function lastWhere<T>(list: readonly T[], ok: (x: T) => boolean): T | undefined {
  for (let i = list.length - 1; i >= 0; i--) if (ok(list[i])) return list[i]
  return undefined
}

/** "STS2" before "STS10". */
export const byId = (a: { id: string }, b: { id: string }): number => a.id.localeCompare(b.id, 'en', { numeric: true })

/** Share (0 to 100) of one state in a split. */
export function shareOf(states: readonly { id: string; value: number }[], id: string): number {
  const total = states.reduce((n, s) => n + s.value, 0)
  return total > 0 ? (100 * (states.find((s) => s.id === id)?.value ?? 0)) / total : 0
}
