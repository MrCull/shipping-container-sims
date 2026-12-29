/**
 * Collects each crane's start, waits and set-downs per vessel from the event log, for the Crane plan view. The viewer
 * asks once a second, so a read only walks the events since the last one.
 */
import { STS_BUCKET_ENTER, type EngineEvent, type StsTimeBucket } from '../engine'
import type { CraneWork, WaitKind } from '../modules/craneWork'

const WAIT_OF: Partial<Record<StsTimeBucket, WaitKind>> = { box: 'box', ground: 'ground', lashing: 'lashing', rail: 'rail', reposition: 'rail' }

export function createCraneWorkReader() {
  let log: readonly EngineEvent[] | null = null
  let read = 0
  let vessels = new Map<string, Map<string, CraneWork>>()
  /** The crane's work on the vessel it is at now. */
  let current = new Map<string, CraneWork>()

  function start(vesselId: string, stsId: string, t: number): void {
    const cranes = vessels.get(vesselId) ?? new Map<string, CraneWork>()
    vessels.set(vesselId, cranes)
    const work = cranes.get(stsId) ?? { stsId, startS: t, doneS: null, moveTimes: [], waits: [] }
    work.doneS = null
    cranes.set(stsId, work)
    current.set(stsId, work)
  }

  function take(e: EngineEvent): void {
    if (e.type === 'WorkPackageStarted') start(e.payload.vesselId, e.payload.stsId, e.t)
    const stsId = (e.payload as { stsId?: string }).stsId
    const work = stsId === undefined ? undefined : current.get(stsId)
    if (!work) return
    if (e.type === 'StsGrounded' || e.type === 'StsLoaded') work.moveTimes.push(e.t)
    const bucket = STS_BUCKET_ENTER[e.type]
    if (!bucket) return
    const kind = WAIT_OF[bucket]
    const last = work.waits[work.waits.length - 1]
    const open = last && last.toS === null ? last : null
    if (open?.kind !== kind) {
      if (open) open.toS = e.t
      if (kind) work.waits.push({ kind, fromS: e.t, toS: null })
    }
    if (bucket === 'done') {
      work.doneS = e.t
      current.delete(work.stsId) // on its way to the next vessel, until a package starts there
    }
  }

  /** The cranes that have started on a vessel. `events`: the live log (a new run or a restore brings a new array). */
  return (events: readonly EngineEvent[], vesselId: string): CraneWork[] => {
    if (events !== log || events.length < read) {
      log = events
      read = 0
      vessels = new Map()
      current = new Map()
    }
    for (; read < events.length; read++) take(events[read])
    return [...(vessels.get(vesselId)?.values() ?? [])]
  }
}
