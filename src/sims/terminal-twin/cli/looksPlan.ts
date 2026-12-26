/** What `tt:looks` photographs and which pictures it pairs: the pure half of looks.ts (no browser, no files). */
import type { CameraPose } from '../modules/cameraKeys'

export interface Look {
  name: string
  /** Sim time, s; the run starts at 08:00 local. */
  at: number
  /** Daylight lock: off lets dusk and night fall. */
  daylight: boolean
  pose: CameraPose
}

const pose = (x: number, y: number, z: number, distance: number, azimuth: number, polar: number): CameraPose => ({ target: { x, y, z }, distance, azimuth, polar })
const QUAY = pose(150, 8, -10, 90, 1.15, 1.42)
const HOUR = 3600
const DEFAULT_HOURS = 3

/** Coordinates are the TTI baseline's (scene metres: x along the quay, water towards -z). */
export const LOOKS: readonly Look[] = [
  { name: 'quay', at: 3 * HOUR, daylight: true, pose: QUAY },
  { name: 'waterline', at: 3 * HOUR, daylight: true, pose: pose(170, 4, -40, 110, 2.7, 1.45) },
  { name: 'yard', at: 3 * HOUR, daylight: true, pose: pose(205, 3, 222.75, 45, 0.464, 0.73) },
  { name: 'stalls', at: 3 * HOUR, daylight: true, pose: pose(119.5, 2, 385, 30, 0.464, 1.3) },
  { name: 'trailer-park', at: 3 * HOUR, daylight: true, pose: pose(330, 2, 475, 70, 0.6, 1.25) },
  { name: 'landside', at: 3 * HOUR, daylight: true, pose: pose(405, 3, 532, 297, 0.464, 1.25) },
  { name: 'overview', at: 3 * HOUR, daylight: true, pose: pose(425, 3, 322, 993, 0.464, 0.73) },
  { name: 'dusk-quay', at: 11.1 * HOUR, daylight: false, pose: QUAY },
  { name: 'night-quay', at: 14 * HOUR, daylight: false, pose: QUAY },
  { name: 'night-yard', at: 14 * HOUR, daylight: false, pose: pose(300, 5, 180, 330, 0.45, 1.15) },
]

/** A mistake in the command line: looks.ts prints it with the usage and exits 2. */
export class UsageError extends Error {}

export const VIEW_FORMAT = 'name=x,y,z,distance,azimuth,polar[@hours[:dark]]'

/**
 * One `--view`: the six numbers of `window.__tt.cameraPose()`, then optionally the sim hours after 08:00 (default 3)
 * and `:dark` to let dusk and night fall instead of locking daylight.
 */
export function parseView(text: string): Look {
  const m = /^([\w-]+)=([^@]+)(?:@([\d.]+)(:dark)?)?$/.exec(text.trim())
  const n = m?.[2]?.split(',').map((s) => (s.trim() === '' ? NaN : Number(s))) ?? []
  const hours = m?.[3] === undefined ? DEFAULT_HOURS : Number(m[3])
  if (!m || n.length !== 6 || ![...n, hours].every(Number.isFinite) || n[3]! <= 0) {
    throw new UsageError(`Bad --view "${text}": expected ${VIEW_FORMAT}`)
  }
  return { name: m[1]!, at: hours * HOUR, daylight: !m[4], pose: pose(n[0]!, n[1]!, n[2]!, n[3]!, n[4]!, n[5]!) }
}

/**
 * The views to take, in sim-time order (a run only goes forward): every fixed view by default, only the custom ones
 * when there are any, and the fixed ones named by `only` either way.
 */
export function planLooks(only: readonly string[] | undefined, views: readonly string[]): Look[] {
  const unknown = only?.filter((n) => !LOOKS.some((l) => l.name === n)) ?? []
  if (unknown.length > 0) throw new UsageError(`Unknown view: ${unknown.join(', ')}`)
  const fixed = only ? LOOKS.filter((l) => only.includes(l.name)) : views.length > 0 ? [] : LOOKS
  const looks = [...fixed, ...views.map(parseView)]
  const twice = looks.find((l, i) => looks.findIndex((o) => o.name === l.name) !== i)
  if (twice) throw new UsageError(`Two views are named ${twice.name}`)
  return looks.sort((a, b) => a.at - b.at)
}

/** The pictures two folders share, and the ones only one of them holds. */
export function pairPictures(before: readonly string[], after: readonly string[]): { pairs: string[]; unpaired: string[] } {
  const jpg = (names: readonly string[]): string[] => names.filter((n) => n.endsWith('.jpg')).sort()
  const [a, b] = [jpg(before), jpg(after)]
  return { pairs: a.filter((n) => b.includes(n)), unpaired: [...a.filter((n) => !b.includes(n)), ...b.filter((n) => !a.includes(n))] }
}
