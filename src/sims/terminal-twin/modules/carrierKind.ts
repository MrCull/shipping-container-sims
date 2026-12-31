/**
 * What a box came with and what takes it away (#564): the one place that decides it, so that the 3D colours, the ship's bays, the
 * yard pages, the counts and the box details agree.
 */
import type { ContainerProps } from '../scenario/containerProps'

/** `none`: an empty in store, which nothing waits for. */
export type CarrierKind = 'ship' | 'train' | 'truck' | 'none'
export const CARRIER_KINDS: readonly CarrierKind[] = ['ship', 'train', 'truck', 'none']

const KIND = { vessel: 'ship', rail: 'train', truck: 'truck' } as const

export const cameBy = (props: Pick<ContainerProps, 'inbound'>): CarrierKind => KIND[props.inbound.kind]

/** An import goes by truck unless it is booked on a train. */
export const leavesBy = (props: Pick<ContainerProps, 'outbound' | 'direction'>, full: boolean): CarrierKind =>
  !full && props.direction === 'STORAGE' ? 'none' : KIND[props.outbound.kind]
