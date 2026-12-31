/** Built-in strategies for `trainLoadPlan` (#564): which booked box goes on which wagon place, and in what order they are fetched. */
import { WAGONS } from '../railLayout'
import { placeOnTrain, type TrainWagons } from '../trainPlan'
import type { TrainLoadPlanReply, TrainLoadPlanRequest } from './types'

export const wagonsOf = (req: Pick<TrainLoadPlanRequest, 'wagonType' | 'sections'>): TrainWagons => ({ spec: WAGONS[req.wagonType], wagons: req.sections.length, sectionOf: (w) => req.sections[w] })

/** The boxes that need the least digging first: they are sure to stand beside the track when the train comes, and the yard cranes have time for the others. */
export const fewestDigs = (req: TrainLoadPlanRequest): TrainLoadPlanReply => ({
  places: inLoadingOrder(placeOnTrain(wagonsOf(req), [...req.boxes].sort((a, b) => a.blockers - b.blockers || (a.containerId < b.containerId ? -1 : 1)))),
})

/** The boxes as they were booked. */
export const bookingOrder = (req: TrainLoadPlanRequest): TrainLoadPlanReply => ({ places: inLoadingOrder(placeOnTrain(wagonsOf(req), req.boxes)) })

/** A bottom box before the one that goes on top of it. */
const inLoadingOrder = (places: TrainLoadPlanReply['places']): TrainLoadPlanReply['places'] => [...places.filter((p) => p.deck === 0), ...places.filter((p) => p.deck > 0)]
