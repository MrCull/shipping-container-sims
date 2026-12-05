/**
 * Load profile (spec #425, #428): the one definition of what makes two load boxes "the same" for stowage. The KPI
 * (`kpis.loadStowage`), the grouped booking (#430) and the load package split (#431) all key on it, so they cannot
 * disagree. Key order: POD, then laden or empty, then size (20 or 40; a 40HC counts as 40).
 */
import type { ContainerSize } from './types'

/** What the profile reads of a box (or of an empties requirement). */
export interface ProfileInput {
  /** Port of discharge (UN/LOCODE). */
  pod: string
  /** Laden (true) or empty. */
  laden: boolean
  size: ContainerSize
}

/** The profile's size: 20 or 40; a 40HC stows as a 40. */
export const profileSize = (size: ContainerSize): '20' | '40' => (size === '20' ? '20' : '40')

/** The profile key, e.g. `NLRTM|L|40`. Equal keys = one profile. */
export const profileKey = (box: ProfileInput): string => `${box.pod}|${box.laden ? 'L' : 'E'}|${profileSize(box.size)}`

/** The profile key of a container (its stored POD, laden or empty, size). */
export const profileOfContainer = (c: { props: { pod: string }; full: boolean; size: ContainerSize }): string =>
  profileKey({ pod: c.props.pod, laden: c.full, size: c.size })
