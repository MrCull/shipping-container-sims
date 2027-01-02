/** How fast this computer makes study runs (#685), per terminal, in localStorage: a per-viewer convenience, every access guarded. Nothing leaves the computer. */
import type { Pace } from '../study/estimate'

const KEY = 'terminal-twin.study-pace'
const LAST = '*'

const sound = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0

function read(): Record<string, unknown> {
  try {
    const kept: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '{}')
    return kept && typeof kept === 'object' ? (kept as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

/** Of this terminal, else of the last study on any other; null before the first. */
export function studyPace(terminal: string): Pace | null {
  const kept = read()
  if (sound(kept[terminal])) return { perWork: kept[terminal], same: true }
  return sound(kept[LAST]) ? { perWork: kept[LAST], same: false } : null
}

export function keepStudyPace(terminal: string, secondsPerWork: number): void {
  if (!sound(secondsPerWork)) return
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ ...read(), [terminal]: secondsPerWork, [LAST]: secondsPerWork }))
  } catch {
    // blocked or full: the next estimate is a guess again
  }
}
