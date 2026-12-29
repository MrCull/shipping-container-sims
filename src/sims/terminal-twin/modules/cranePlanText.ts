/** How the Crane plan view words a slip from the first plan. */
import { t } from '../i18n/messages'
import { ON_TIME_S } from './cranePlanView'

/** Hours and minutes, no seconds: "2 h 15 min". */
export function hoursMinutes(s: number): string {
  const total = Math.round(Math.abs(s) / 60)
  const h = Math.floor(total / 60)
  const n = total % 60
  return h === 0 ? t('cranePlan.minutes', { n }) : n === 0 ? t('cranePlan.hours', { h }) : t('cranePlan.hoursMinutes', { h, n })
}

/** The same for a slim bay column: "2h15", "42m". */
export function shortTime(s: number): string {
  const total = Math.round(Math.abs(s) / 60)
  const h = Math.floor(total / 60)
  const n = total % 60
  return h === 0 ? t('cranePlan.shortMinutes', { n }) : t('cranePlan.shortHours', { h, n: String(n).padStart(2, '0') })
}

/** "2 h 15 min late" on a crane's card, "2h15 late" under a bay. */
export function slipText(slipS: number, where: 'card' | 'badge'): string {
  if (Math.abs(slipS) < ON_TIME_S) return t(`cranePlan.${where}.onTime`)
  const time = where === 'card' ? hoursMinutes(slipS) : shortTime(slipS)
  return t(`cranePlan.${where}.${slipS > 0 ? 'late' : 'early'}`, { time })
}
