/** How the yard crane pages name cranes and what they do. The activities double as the `.state-*` colours of `skin.css`. */
import { t } from '../i18n/messages'
import type { ScenarioConfig } from '../scenario/types'
import { YARD_ACTIVITIES, yardCraneIds, type YardActivity, type YardCrane, type YardEnd, type YardSplit } from './yardCranes'

type Named = Pick<YardCrane, 'blockId' | 'end'>

/** "B13 WSTP crane"; "B13 yard crane" in a block that has one. */
export const yardCraneName = (c: Named): string => t(`info.asc.crane.${c.end ?? 'only'}`, { block: c.blockId })

/** The same by id, for the window's title and picker. */
export function yardCraneNameOf(id: string, config: ScenarioConfig): string {
  const c = yardCraneIds(config).find((x) => x.id === id)
  return c ? yardCraneName(c) : id
}

/** "13W" on a small button. */
export const yardCraneShort = (c: Named): string => (/\d+$/.exec(c.blockId)?.[0] ?? c.blockId) + (c.end === null ? '' : t(`info.asc.short.${c.end}`))

export const yardActivityLabel = (a: YardActivity): string => t(`info.asc.state.${a}`)

/** The states of a split bar. A crane that works one end shows only that end's work, unless it did help out at the other. */
export const yardStates = (split: YardSplit, end: YardEnd) =>
  YARD_ACTIVITIES.filter((a) => split[a] > 0 || !((a === 'ship' && end === 'lstp') || (a === 'truck' && end === 'wstp'))).map((a) => ({ id: a, label: yardActivityLabel(a), value: split[a] }))
