/** Wording shared by the info window's pages. */
import { t, type MessageKey, type MessageParams } from '../i18n/messages'
import { hoursMinutes } from './cranePlanText'

/** A length of time to the minute: "0 min", "under 1 min", "62 min" up to an hour and a half, then "4 h 52 min". */
export function minutes(s: number): string {
  if (s < 1) return t('cranePlan.minutes', { n: 0 })
  if (s < 60) return t('info.underMinute')
  return s < 5400 ? t('cranePlan.minutes', { n: Math.round(s / 60) }) : hoursMinutes(s)
}

/** A short length of time to the second: "1 min 48 s". */
export const minutesSeconds = (s: number): string => t('info.minutesSeconds', { n: Math.floor(Math.round(s) / 60), s: Math.round(s) % 60 })

/** The period the figures cover, for the end of a label: "last 2 hours", or "since the start" before that much has passed. */
export const periodText = (periodS: number): string => t(periodS < 7200 ? 'info.sinceStart' : 'info.last2Hours')

/** The same inside a sentence: "in the last 2 hours", or "since the start". */
export const inPeriod = (periodS: number): string => t(periodS < 7200 ? 'info.sinceStart' : 'info.inLast2Hours')

/** A message split where its `{link}` goes, so a component can put a link there. */
export function aroundLink(key: MessageKey, params?: MessageParams): [string, string] {
  const [before, after = ''] = t(key, params).split('{link}')
  return [before, after]
}
