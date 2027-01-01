/** What a `yardAllocation` decision had to choose from (#645), from the request as it was sent. Pure TS. */
import { candidateSlots, type EventOf, type YardAllocationRequest } from '../engine'

export interface YardDecisionView {
  containerId: string
  blockId: string
  size: YardAllocationRequest['size']
  /** Places the box could legally take then, each counted once; a 40 ft place covers two bays. They can overlap. */
  positions: number
  /** The chosen place, 'none-legal' (there was none), 'declined' (the strategy took none of them), or null while it is open. */
  outcome: { slotId: string } | 'none-legal' | 'declined' | null
}

export function yardDecisionOf(request: YardAllocationRequest, resolved: EventOf<'DecisionResolved'> | null): YardDecisionView {
  const positions = candidateSlots(request).length
  const view = { containerId: request.containerId, blockId: request.blockId, size: request.size, positions }
  if (resolved?.payload.decisionPoint !== 'yardAllocation') return { ...view, outcome: null }
  const { slotId } = resolved.payload.reply
  return { ...view, outcome: slotId !== null ? { slotId } : positions === 0 ? 'none-legal' : 'declined' }
}
