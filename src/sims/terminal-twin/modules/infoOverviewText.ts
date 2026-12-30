/** The sentence at the top of the Dashboard's overview. */
import { t } from '../i18n/messages'
import type { EquipmentData } from './infoEquipment'

/** "Right now 2 of 8 quay cranes are waiting for a box, 19 of 23 shuttles have no job and 4 of 32 yard cranes are digging boxes out." */
export function overviewLead({ quay, shuttles, yard }: EquipmentData, number: (n: number) => string): string {
  const part = <M extends { now: { activity: string } | null }>(key: 'sts' | 'shc' | 'asc', machines: readonly M[] | undefined, activity: string): string[] =>
    machines && machines.length > 0 ? [t(`info.overview.lead.${key}`, { n: number(machines.filter((m) => m.now?.activity === activity).length), of: number(machines.length) })] : []
  const parts = [...part('sts', quay?.cranes, 'box'), ...part('shc', shuttles?.shuttles, 'idle'), ...part('asc', yard?.cranes, 'dig')]
  if (parts.length === 0) return t('info.overview.lead.none')
  const list = parts.length === 1 ? parts[0] : t('info.overview.lead.and', { list: parts.slice(0, -1).join(', '), last: parts[parts.length - 1] })
  return t('info.overview.lead', { list })
}
