/** Wording shared by the yard pages (info window). */
import { t } from '../i18n/messages'
import type { YardBlock } from './yardBlocks'
import type { YardCrane } from './yardCranes'

/** Why a block needs a look, in a sentence: what holds up a quay crane now comes first. */
export function blockReason(block: YardBlock, cranes: readonly Pick<YardCrane, 'now'>[]): string {
  const { waitingSts, calledToDig, truckBays } = block
  if (waitingSts.length > 0) return t(waitingSts.length > 1 ? 'info.yard.why.waitingMore' : 'info.yard.why.waiting', { cranes: waitingSts.join(', ') })
  if (calledToDig > 0) return t(calledToDig > 1 ? 'info.yard.why.called' : 'info.yard.why.calledOne', { n: calledToDig })
  if (cranes.some((c) => c.now.activity === 'dig')) return t('info.yard.why.digging')
  const trucks = truckBays.filter((s) => s !== null && s.atS !== null).length
  if (trucks > 0) return t(trucks > 1 ? 'info.yard.why.trucks' : 'info.yard.why.trucksOne', { n: trucks })
  return t('info.yard.why.none')
}
