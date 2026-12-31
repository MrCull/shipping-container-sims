/** What the pages say about trains (#564). */
import { trainTimesOf } from '../engine'
import type { Formatter } from '../i18n/format'
import { t, tCount } from '../i18n/messages'
import type { ScenarioConfig } from '../scenario/types'
import { minutes } from './infoText'
import { buried, isHere, type TrainBoxView, type TrainsData, type TrainView, type WaitsOn } from './trains'

export const trainIds = (config: ScenarioConfig): string[] => trainTimesOf(config).map((x) => x.id)

/** "Train 2 to Madrid", or "Train 2" where the scenario does not say where they go. */
export function trainName(id: string, config: Pick<ScenarioConfig, 'rail'>): string {
  const n = Number(/\d+$/.exec(id)?.[0])
  return config.rail?.place ? t('info.train.nameTo', { n, place: config.rail.place }) : t('info.train.name', { n })
}

/** A time of day, with its weekday when that is not today. */
export function trainClock(fmt: Pick<Formatter, 'shortClock'>, startIso: string, s: number, nowS: number): string {
  const { day, time } = fmt.shortClock(startIso, s)
  return day === fmt.shortClock(startIso, nowS).day ? time : t('info.train.clock', { day, time })
}

/** How the train stands: here and working, ready, or still to come. */
export function trainLead(train: TrainView, name: string, clock: (s: number) => string): string {
  if (train.status === 'departed') return t('info.train.lead.left', { name, time: clock(train.departedS!) })
  if (train.readyS !== null) return t('info.train.lead.ready', { name, time: clock(train.departS) })
  const spare = train.deadlineS - train.expectedReadyS
  if (!isHere(train)) return t('info.train.lead.comes', { name, time: clock(train.arriveS), leaves: clock(train.departS) })
  const ready = { name, time: clock(train.expectedReadyS), margin: minutes(Math.abs(spare)) }
  const under = buried(train)
  return [
    t(spare >= 0 ? 'info.train.lead.inTime' : 'info.train.lead.late', ready),
    under.boxes > 0 ? tCount('info.train.lead.buried', under.boxes, { n: under.boxes, over: under.onTop }) : '',
  ]
    .filter(Boolean)
    .join(' ')
}

/** The same in a few words, for the front page. */
export function trainShort(train: TrainView, name: string): string {
  if (train.readyS !== null) return t('info.train.short.ready', { name })
  const spare = train.deadlineS - train.expectedReadyS
  return t(spare >= 0 ? 'info.train.short.inTime' : 'info.train.short.late', { name, margin: minutes(Math.abs(spare)) })
}

/** The `.at-*` colour (`skin.css`) of a box and what it means. */
export type TrainColour = 'in' | 'train' | 'beside' | 'moving' | 'yard' | 'dig'
export const OUT_COLOURS: readonly TrainColour[] = ['train', 'beside', 'moving', 'yard', 'dig']
export const colourOfOut = (b: Pick<TrainBoxView, 'place' | 'onTop'>): TrainColour => (b.place === 'yard' && b.onTop > 0 ? 'dig' : b.place)
export const colourName = (c: TrainColour, on: WaitsOn = 'ground'): string => t(c === 'beside' ? `info.train.colour.beside.${on}` : `info.train.colour.${c}`)

/** What keeps the pace down now: the machines at the track, or the boxes that have not come yet. */
export function paceSetter(train: TrainView, data: Pick<TrainsData, 'row' | 'waitsOn'>): string {
  if (train.status !== 'working') return '–'
  const stillOn = train.boxes.some((b) => b.way === 'in' && b.doneS === null)
  if (!stillOn && !data.row.some((p) => p.way === 'out')) return t('info.train.pace.boxes')
  if (stillOn && data.row.every((p) => p.containerId !== null)) return t(`info.train.pace.row.${data.waitsOn}`)
  return t(data.waitsOn === 'cassettes' ? 'info.train.pace.gantries' : 'info.train.pace.stackers')
}
