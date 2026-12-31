/**
 * An event's JSON as the event-log hash takes it (`simulation.ts#commit`). The text is exactly `JSON.stringify` of the
 * event minus the parts below, so every shortcut here must give the same characters: `tests/event-json.test.ts`.
 *
 * The pre-run phase writes each `yardAllocation` request twice (requested, resolved), with the top box of every stack of
 * a block in it: two thousand million characters for London Gateway's peak day (#618). So there a request is turned
 * into text once, and a stack's top box once for as long as it lies there.
 */
import type { YardAllocationRequest, YardBoxView } from './decisions/types'
import type { EngineEvent } from './events'

/** A motion leg's reverse mark as it appears in an event's JSON; cut out of the event-log hash (#454). */
const REVERSE_MARK_JSON = ',"reverse":true'
const withoutReverseMark = (json: string): string => (json.includes(REVERSE_MARK_JSON) ? json.split(REVERSE_MARK_JSON).join('') : json)
/** Stands in for a value whose text is already known. No earlier field of a pre-run event can hold it. */
const HOLE = '\u0001'
const HOLE_JSON = JSON.stringify(HOLE)

/** `JSON.stringify(value)` cut at the hole in it: the text before and after. */
function aroundHole(value: unknown): [string, string] {
  const text = JSON.stringify(value)
  const at = text.indexOf(HOLE_JSON)
  return [text.slice(0, at), text.slice(at + HOLE_JSON.length)]
}

/** One per simulation: remembers the pre-run texts it can use again. */
export function createEventJson(): (ev: EngineEvent) => string[] {
  /** The pre-fill makes a view once per box and never changes it. */
  const views = new WeakMap<YardBoxView, string>()
  let lastRequest: unknown = null
  let lastPieces: string[] = []

  function viewJson(view: YardBoxView | null): string {
    if (view === null) return 'null'
    let json = views.get(view)
    if (json === undefined) views.set(view, (json = JSON.stringify(view)))
    return json
  }

  function requestPieces(request: YardAllocationRequest): string[] {
    if (request !== lastRequest) {
      lastRequest = request
      if (request.stackTops) {
        const [before, after] = aroundHole({ ...request, stackTops: HOLE })
        lastPieces = [before, `[${request.stackTops.map(viewJson).join(',')}]`, after]
      } else lastPieces = [JSON.stringify(request)]
    }
    return lastPieces
  }

  /**
   * The text in pieces, to be hashed one after the other: putting them together would copy each request twice more.
   *
   * A measured wall latency is not reproducible with a real async handler, so it is not hashed. Nor is a motion leg's
   * `reverse` mark (#454): it says how a leg the trip already fixes is drawn, so marking it changes no hash (the segment
   * sets it last, so its text is always `,"reverse":true`).
   */
  return (ev) => {
    if (ev.type === 'DecisionResolved' && ev.payload.wallLatencyMs !== undefined) {
      return [JSON.stringify(ev, (k, v) => (k === 'wallLatencyMs' ? undefined : v))]
    }
    if ((ev.type === 'DecisionRequested' || ev.type === 'DecisionResolved') && ev.payload.preRun) {
      // the request, always the pre-fill's own, holds no motion leg; the reply is the handler's and may hold anything
      const [before, after] = aroundHole({ ...ev, payload: { ...ev.payload, request: HOLE } })
      return [before, ...requestPieces(ev.payload.request as YardAllocationRequest), withoutReverseMark(after)]
    }
    return [withoutReverseMark(JSON.stringify(ev))]
  }
}
