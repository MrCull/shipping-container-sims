import { placeOf } from '../terminals/catalogue'
import { defaultStartDate } from './time'

/** When a run from the start screen begins (local time): this week, or for a planned version its own first day. */
export function startDateOf(preset: string): Date {
  const place = placeOf(preset)
  if (!place?.version.planned) return defaultStartDate()
  const day = new Date(`${place.version.startDate}T00:00:00`)
  day.setSeconds(place.scenario.operating.startClockS)
  return day
}
