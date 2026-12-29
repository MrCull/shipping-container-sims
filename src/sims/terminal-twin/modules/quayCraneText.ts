/** How the quay crane pages name what a crane does. The ids double as the `.state-*` colours of `skin.css`. */
import { t, type MessageKey } from '../i18n/messages'
import { CRANE_ACTIVITIES, type CraneActivity, type CraneSplit, type QuayCrane } from './quayCranes'

export const activityLabel = (a: CraneActivity): string => t(`info.sts.state.${a}`)

/** The states of a split bar. "No ship" is left out while no crane was without one. */
export const craneStates = (split: CraneSplit) => CRANE_ACTIVITIES.filter((a) => a !== 'idle' || split.idle > 0).map((a) => ({ id: a, label: activityLabel(a), value: split[a] }))

export const stateNow = (c: QuayCrane): { id: CraneActivity; label: string } => {
  const id = c.now?.activity ?? 'idle'
  return { id, label: activityLabel(id) }
}

/** The message of what a crane is doing now (a wait for a box is worded with where that box is instead). */
export function doingKey(c: QuayCrane): MessageKey {
  if (!c.now) return 'info.sts.doing.notStarted'
  if (c.now.bucket === 'cycle') return c.work?.kind === 'load' ? 'info.sts.doing.load' : 'info.sts.doing.discharge'
  return `info.sts.doing.${c.now.bucket}`
}
