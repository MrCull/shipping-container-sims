/** Times and figures as the what-if studies show them: the clock of the run on screen, and spans in hours and minutes. */
import { hoursMinutes } from '../modules/cranePlanText'
import { t } from '../i18n/messages'
import { useTwinStore } from '../store/twinStore'

/** Time a study will take is never known to the minute: to 5 min from ten minutes on, to a quarter from an hour, to half an hour from three. */
function rounded(s: number): number {
  const to = s < 600 ? 60 : s < 3600 ? 300 : s < 10_800 ? 900 : 1800
  return Math.max(60, Math.round(s / to) * to)
}

export function useStudyText() {
  const store = useTwinStore()
  const num = (n: number): string => store.fmt.number(n, 0)
  /** Under ten minutes the seconds count: a ship that leaves one second later still leaves later. */
  const span = (s: number): string => (Math.abs(s) >= 600 ? hoursMinutes(Math.abs(s)) : Math.abs(s) >= 60 ? store.fmt.duration(Math.round(Math.abs(s))) : t('unit.seconds', { value: store.fmt.number(Math.abs(s), Math.abs(s) < 10 && !Number.isInteger(s) ? 1 : 0) }))
  return {
    num,
    metres: (m: number): string => store.fmt.length(m, 0),
    span,
    roughly: (s: number): string => hoursMinutes(rounded(s)),
    clock: (s: number): string => {
      const at = store.fmt.shortClock(store.choice.startDateTime, s)
      return `${at.day} ${at.time}`
    },
    signed: (s: number): string => (s === 0 ? '0' : `${s > 0 ? '+' : '−'}${span(s)}`),
  }
}
