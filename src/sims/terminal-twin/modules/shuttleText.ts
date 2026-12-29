/** How the shuttle pages name what a shuttle does. The ids double as the `.state-*` colours of `skin.css`. */
import { t, type MessageKey } from '../i18n/messages'
import { SHUTTLE_ACTIVITIES, type Shuttle, type ShuttleActivity, type ShuttleJob, type ShuttleSplit } from './shuttles'

export const activityLabel = (a: ShuttleActivity): string => t(`info.shc.state.${a}`)

/** The states of a split bar. "No job" is always named, so that its gap is not taken for a wait. */
export const shuttleStates = (split: ShuttleSplit) => SHUTTLE_ACTIVITIES.map((a) => ({ id: a, label: activityLabel(a), value: split[a] }))

export const stateNow = (s: Shuttle): { id: ShuttleActivity; label: string } => ({ id: s.now.activity, label: activityLabel(s.now.activity) })

/** The boxes of a job: "HDMU4156550", or two joined by "and". */
export const boxNames = (job: ShuttleJob): string => (job.boxIds.length > 1 ? t('info.shc.twoBoxes', { a: job.boxIds[0], b: job.boxIds[1] }) : job.boxIds[0])

const JUST_NOW_S = 60

/** The sentence on what a shuttle is doing at `nowS`; `{box}`, `{from}` and `{to}` are filled in by `JobText.vue`, with links. */
export function doingKey(s: Shuttle, nowS: number): MessageKey {
  const { activity } = s.now
  if (!s.job) {
    if (activity === 'fetch') return 'info.shc.doing.drive'
    if (s.totalBoxes === 0) return 'info.shc.doing.never'
    return nowS - s.last[0].endS! < JUST_NOW_S ? 'info.shc.doing.free' : 'info.shc.doing.idle'
  }
  if (activity === 'wait') return s.job.onBoard ? 'info.shc.doing.waitLoaded' : 'info.shc.doing.waitEmpty'
  if (activity === 'carry') return s.job.onBoard ? 'info.shc.doing.carry' : 'info.shc.doing.leave'
  return 'info.shc.doing.fetch'
}
