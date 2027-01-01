/** What `tt:looks` photographs and which pictures it pairs: the pure half of looks.ts (no browser, no files). */
import type { CameraPose } from '../modules/cameraKeys'

export interface Look {
  name: string
  /** Sim time, s; the run starts at 08:00 local. */
  at: number
  /** Daylight lock: off lets dusk and night fall. */
  daylight: boolean
  pose: CameraPose
  /** Aim at this machine, vessel or box where it is at `at`, in place of the pose's target. */
  entity?: string
}

const pose = (x: number, y: number, z: number, distance: number, azimuth: number, polar: number): CameraPose => ({ target: { x, y, z }, distance, azimuth, polar })
const QUAY = pose(150, 8, -10, 90, 1.15, 1.42)
const HOUR = 3600
const DEFAULT_HOURS = 3

/** Coordinates are the TTI baseline's (scene metres: x along the quay, water towards -z). */
export const LOOKS: readonly Look[] = [
  { name: 'quay', at: 3 * HOUR, daylight: true, pose: QUAY },
  { name: 'waterline', at: 3 * HOUR, daylight: true, pose: pose(170, 4, -40, 110, 2.7, 1.45) },
  { name: 'yard', at: 3 * HOUR, daylight: true, pose: pose(212, 3, 263.15, 45, 0.464, 0.73) },
  { name: 'stalls', at: 3 * HOUR, daylight: true, pose: pose(144.5, 2, 425.4, 30, 0.464, 1.3) },
  { name: 'trailer-park', at: 3 * HOUR, daylight: true, pose: pose(330, 2, 515.4, 70, 0.6, 1.25) },
  { name: 'landside', at: 3 * HOUR, daylight: true, pose: pose(383, 3, 572.4, 297, 0.464, 1.25) },
  { name: 'overview', at: 3 * HOUR, daylight: true, pose: pose(425, 3, 362.4, 993, 0.464, 0.73) },
  { name: 'dusk-quay', at: 11.1 * HOUR, daylight: false, pose: QUAY },
  { name: 'night-quay', at: 14 * HOUR, daylight: false, pose: QUAY },
  { name: 'night-yard', at: 14 * HOUR, daylight: false, pose: pose(300, 5, 220.4, 330, 0.45, 1.15) },
]

/** A mistake in the command line: looks.ts prints it with the usage and exits 2. */
export class UsageError extends Error {}

export const VIEW_FORMAT = 'name=<x,y,z|entity id>,distance,azimuth,polar[@<hours>[h]|@<seconds>s[:dark]] (angles in radians)'

/**
 * One `--view`: the six numbers of `window.__tt.cameraPose()`, or an entity id (`STS01`, `B01-ASC1`, a box) in place of the
 * first three to aim at it wherever it is. Then optionally the sim time, in hours after 08:00 (default 3; `@2.5` or `@2.5h`) or in seconds with an
 * `s` (`@1535.8s`, as the event log gives it), and `:dark` to let dusk and night fall instead of locking daylight.
 */
export function parseView(text: string): Look {
  const m = /^([\w-]+)=([^@]+)(?:@([\d.]+)([hs])?(:dark)?)?$/.exec(text.trim())
  const parts = m?.[2]?.split(',').map((s) => s.trim()) ?? []
  const entity = parts.length === 4 && /^[A-Za-z][\w:-]*$/.test(parts[0]!) ? parts[0] : undefined
  const n = (entity ? ['0', '0', '0', ...parts.slice(1)] : parts).map((s) => (s === '' ? NaN : Number(s)))
  const at = m?.[3] === undefined ? DEFAULT_HOURS * HOUR : Number(m[3]) * (m[4] === 's' ? 1 : HOUR)
  if (!m || n.length !== 6 || ![...n, at].every(Number.isFinite) || n[3]! <= 0) {
    throw new UsageError(`Bad --view "${text}": expected ${VIEW_FORMAT}`)
  }
  const [azimuth, polar] = [n[4]!, n[5]!]
  // degrees would photograph some other side without a word: each such picture costs a run of a minute
  if (Math.abs(azimuth) > 2 * Math.PI || polar < 0 || polar > Math.PI) {
    const radians = (deg: number): number => Number(((deg * Math.PI) / 180).toFixed(3))
    throw new UsageError(`Bad --view "${text}": azimuth and polar are radians (in degrees they would be ${radians(azimuth)},${radians(polar)})`)
  }
  return { name: m[1]!, at, daylight: !m[5], pose: pose(n[0]!, n[1]!, n[2]!, n[3]!, n[4]!, n[5]!), ...(entity && { entity }) }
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
