/**
 * Where an export box was while a quay crane stood waiting for it (#654): one wait, `StsWaitingForBox` up to the next
 * `StsBoxWaitEnded` of the same crane and box, split at the moments the box changed hands. Read from the log in
 * processing order (`seq`) up to the displayed time, so nothing later is used. It says where the box was seen, not why the
 * crane waited: a span that the events do not account for is `unknown`.
 */
import type { CustodyKind, EngineEvent, EventOf } from '../engine'

/** `yardCrane`, `shuttle` and `outside` move or keep it out of reach; on `pad` and `quay` it stands. */
export type BoxPlace = 'yard' | 'yardCrane' | 'pad' | 'shuttle' | 'quay' | 'crane' | 'outside'

export interface BoxWaitSpan {
  place: BoxPlace | 'unknown'
  /** The machine, slot, pad or ground position; null when unknown or not recorded. */
  at: { kind: CustodyKind; id: string } | null
  fromS: number
  toS: number
  /** The event that put the box there; null for where it stood at the start of the run, or unknown. */
  eventId: number | null
}

export interface CraneBoxWait {
  stsId: string
  containerId: string
  /** The `StsWaitingForBox` it starts with: its id and its place in the processing order, which tells repeated waits apart. */
  openedBy: { eventId: number; seq: number }
  fromS: number
  /** The end of the wait, or the displayed time while it is open. */
  toS: number
  open: boolean
  /** In time order, without gaps: together exactly `toS - fromS`. Spans of no length are left out. */
  spans: BoxWaitSpan[]
  /** Events that do not fit where the box was last seen; the time before each is unknown. */
  misfits: { eventId: number; type: EngineEvent['type'] }[]
  /** The crane's own count (`waitedS`) where it is not the time between the two events; null when it agrees or the wait is open. */
  countedS: number | null
}

/** One wait: by an event of it, or a crane, whose latest wait it is. */
export type BoxWaitRef = { eventId: number } | { stsId: string }

/** The id of the worker query `craneBoxWait`, both ways. */
export const boxWaitId = (of: BoxWaitRef): string => ('eventId' in of ? `event:${of.eventId}` : `crane:${of.stsId}`)
export function boxWaitRef(id: string): BoxWaitRef {
  const [, by, name] = /^(event|crane):(.+)$/.exec(id) ?? []
  if (!by) throw new Error(`craneBoxWait: "${id}" is neither event:<id> nor crane:<id>`)
  return by === 'event' ? { eventId: Number(name) } : { stsId: name }
}

interface Move {
  from: readonly BoxPlace[]
  /** The slot, pad or ground position it was lifted from, where the event names it. */
  source?: string
  to: BoxPlace
  at: { kind: CustodyKind; id: string }
  /** The machine and job that carry the box, for a lift and its set-down; absent where a transfer has none. */
  job?: string
}

const PLACE_OF: Record<CustodyKind, BoxPlace> = {
  yardSlot: 'yard',
  asc: 'yardCrane',
  wtpPad: 'pad',
  shc: 'shuttle',
  groundPosition: 'quay',
  sts: 'crane',
  vesselSlot: 'outside',
  truck: 'outside',
  wagon: 'outside',
  stacker: 'outside',
  external: 'outside',
}

/** The part of a shuttle event that is about `boxId`: a twin carry names two boxes. */
const shareOf = <T extends { containerId: string }>(p: T & { twin?: Omit<T, 'twin'> | { containerId: string } }, boxId: string): T | null =>
  p.containerId === boxId ? p : p.twin?.containerId === boxId ? (p.twin as T) : null

const yardCrane = (ascId: string) => ({ kind: 'asc', id: ascId }) as const
const shuttle = (shcId: string) => ({ kind: 'shc', id: shcId }) as const

/** The transfer of custody of `boxId` in an event; null for every other event. A route or a job alone moves nothing. */
function moveOf(e: EngineEvent, boxId: string): Move | null {
  switch (e.type) {
    case 'AscRetrieved':
    case 'AscPicked':
    case 'AscPickedFromTruck':
    case 'AscStacked':
    case 'AscDroppedAtWtp':
    case 'AscDroppedAtStall': {
      const p = e.payload
      if (p.containerId !== boxId) return null
      const job = `${p.ascId}|${p.jobId}`
      if (e.type === 'AscRetrieved') return { from: ['yard'], source: e.payload.yardSlotId, to: 'yardCrane', at: yardCrane(p.ascId), job }
      if (e.type === 'AscPicked') return { from: ['pad'], source: e.payload.wtpPadId, to: 'yardCrane', at: yardCrane(p.ascId), job }
      if (e.type === 'AscPickedFromTruck') return { from: ['outside'], to: 'yardCrane', at: yardCrane(p.ascId), job }
      if (e.type === 'AscStacked') return { from: ['yardCrane'], to: 'yard', at: { kind: 'yardSlot', id: e.payload.yardSlotId }, job }
      if (e.type === 'AscDroppedAtWtp') return { from: ['yardCrane'], to: 'pad', at: { kind: 'wtpPad', id: e.payload.wtpPadId }, job }
      return { from: ['yardCrane'], to: 'outside', at: { kind: 'truck', id: e.payload.truckId }, job }
    }
    case 'ShcPickedAtWtp':
    case 'ShcDroppedAtGround': {
      const p = e.payload
      if (p.containerId !== boxId) return null
      const job = `${p.shcId}|${p.jobId}`
      if (e.type === 'ShcPickedAtWtp') return { from: ['pad'], source: e.payload.wtpPadId, to: 'shuttle', at: shuttle(p.shcId), job }
      return { from: ['shuttle'], to: 'quay', at: { kind: 'groundPosition', id: e.payload.groundPositionId }, job }
    }
    // a discharge: a transhipment box can still be on its way in when the crane asks for it
    case 'ShcPicked': {
      const p = shareOf(e.payload, boxId)
      return p && { from: ['quay'], source: p.groundPositionId, to: 'shuttle', at: shuttle(e.payload.shcId), job: `${e.payload.shcId}|${p.jobId}` }
    }
    case 'ShcDroppedAtWtp': {
      const p = shareOf(e.payload, boxId)
      return p && { from: ['shuttle'], to: 'pad', at: { kind: 'wtpPad', id: p.wtpPadId }, job: `${e.payload.shcId}|${p.jobId}` }
    }
    case 'StsPicked':
      return shareOf(e.payload, boxId) && { from: ['outside'], to: 'crane', at: { kind: 'sts', id: e.payload.stsId } }
    case 'StsGrounded':
      if (e.payload.containerId !== boxId) return null
      return { from: ['crane'], to: 'quay', at: { kind: 'groundPosition', id: e.payload.groundPositionId } }
    case 'StsLoadPicked':
      if (e.payload.containerId !== boxId) return null
      return { from: ['quay'], source: e.payload.groundPositionId, to: 'crane', at: { kind: 'sts', id: e.payload.stsId } }
    // the land side: a box that comes by truck or train while the crane asks for it
    case 'TruckArrived':
      if (!e.payload.legs.some((l) => l.kind === 'drop' && l.containerId === boxId)) return null
      return { from: ['outside'], to: 'outside', at: { kind: 'truck', id: e.payload.truckId } }
    case 'StackerPicked':
      if (e.payload.containerId !== boxId) return null
      return { from: ['outside', 'pad'], to: 'outside', at: { kind: 'stacker', id: e.payload.stackerId } }
    case 'StackerSetDown':
      if (e.payload.containerId !== boxId) return null
      return { from: ['outside'], to: 'outside', at: { kind: 'wagon', id: e.payload.to } }
    case 'LandCarrierPicked':
    case 'LandCarrierDropped': {
      const p = e.payload
      if (p.containerId !== boxId) return null
      const job = `${p.carrierId}|${p.jobId}`
      if (e.type === 'LandCarrierPicked') return { from: ['outside', 'pad'], to: 'shuttle', at: shuttle(p.carrierId), job }
      return { from: ['shuttle'], to: 'pad', at: { kind: 'wtpPad', id: e.payload.to }, job }
    }
    default:
      return null
  }
}

const isPair = (e: EngineEvent, stsId: string, boxId: string): e is EventOf<'StsWaitingForBox'> | EventOf<'StsBoxWaitEnded'> =>
  (e.type === 'StsWaitingForBox' || e.type === 'StsBoxWaitEnded') && e.payload.stsId === stsId && e.payload.containerId === boxId

/** How many events of the log have been processed by `nowS`. */
function shownCount(log: readonly EngineEvent[], nowS: number): number {
  let lo = 0
  let hi = log.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (log[mid].t <= nowS) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** The index of the opening of the wait that `of` names: an event of it, or a crane, whose latest wait it is; -1 for none. */
function openingIndex(log: readonly EngineEvent[], shown: number, of: BoxWaitRef): number {
  let i = shown - 1
  if ('stsId' in of) {
    while (i >= 0 && !(log[i].type === 'StsWaitingForBox' && (log[i] as EventOf<'StsWaitingForBox'>).payload.stsId === of.stsId)) i--
    return i
  }
  while (i >= 0 && log[i].id !== of.eventId) i--
  if (i < 0) return -1
  const e = log[i]
  if (e.type === 'StsWaitingForBox') return i
  if (e.type !== 'StsBoxWaitEnded') return -1
  const { stsId, containerId } = e.payload
  for (i--; i >= 0; i--) if (isPair(log[i], stsId, containerId)) return log[i].type === 'StsWaitingForBox' ? i : -1
  return -1
}

/**
 * The wait that `of` names, as it looks at `nowS`; null when there is none by then. `placedAt`: where a box stood when the run
 * began, or null: no event tells it.
 */
export function craneBoxWait(
  log: readonly EngineEvent[],
  nowS: number,
  of: BoxWaitRef,
  placedAt: (boxId: string) => { kind: CustodyKind; id: string } | null,
): CraneBoxWait | null {
  const shown = shownCount(log, nowS)
  const start = openingIndex(log, shown, of)
  if (start < 0) return null
  const opening = log[start] as EventOf<'StsWaitingForBox'>
  const { stsId, containerId } = opening.payload

  // where it was when the wait began: the last transfer before it
  let last: { move: Move; eventId: number } | null = null
  for (let i = start - 1; i >= 0 && !last; i--) {
    const move = moveOf(log[i], containerId)
    if (move) last = { move, eventId: log[i].id }
  }
  const placed = last ? null : placedAt(containerId)
  let here: BoxPlace | 'unknown' = last ? last.move.to : placed ? PLACE_OF[placed.kind] : 'unknown'
  let at = last ? last.move.at : placed
  let job = last?.move.job
  let eventId = last?.eventId ?? null

  const spans: BoxWaitSpan[] = []
  const misfits: CraneBoxWait['misfits'] = []
  let since = opening.t
  const close = (toS: number, known: boolean) => {
    if (toS > since) spans.push(known && here !== 'unknown' ? { place: here, at, fromS: since, toS, eventId } : { place: 'unknown', at: null, fromS: since, toS, eventId: null })
    since = toS
  }

  let end: EventOf<'StsBoxWaitEnded'> | null = null
  for (let i = start + 1; i < shown && !end; i++) {
    const e = log[i]
    if (e.type === 'StsBoxWaitEnded' && isPair(e, stsId, containerId)) {
      end = e
      break
    }
    const move = moveOf(e, containerId)
    if (!move) continue
    // a set-down belongs to the lift before it: the same machine on the same job
    const setDown = move.from[0] === 'yardCrane' || move.from[0] === 'shuttle'
    const sameLift = !setDown || job === undefined || job === move.job
    const sameSpot = move.source === undefined || at === null || at.id === move.source
    const fits = here === 'unknown' || (move.from.includes(here) && sameLift && sameSpot)
    if (!fits) misfits.push({ eventId: e.id, type: e.type })
    close(e.t, fits)
    ;({ to: here, at, job } = move)
    eventId = e.id
  }

  const toS = end ? end.t : nowS
  // the crane goes on when its box stands on the quay: anywhere else, a transfer is missing
  const arrived = !end || here === 'quay' || here === 'unknown'
  if (end && !arrived) misfits.push({ eventId: end.id, type: end.type })
  close(toS, arrived)
  return {
    stsId,
    containerId,
    openedBy: { eventId: opening.id, seq: opening.seq },
    fromS: opening.t,
    toS,
    open: !end,
    spans,
    misfits,
    countedS: end && Math.abs(end.payload.waitedS - (end.t - opening.t)) > 1e-6 ? end.payload.waitedS : null,
  }
}
