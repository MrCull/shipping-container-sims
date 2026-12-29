/**
 * Reads each quay crane's time from the event log: the one source for what a crane did and waited for, used by the Crane
 * plan view (`craneWorkOn`, per vessel) and the quay crane pages (`modules/quayCranes.ts`, across vessels). The windows
 * ask once a second, so a read only walks the events since the last one.
 */
import { STS_BUCKET_ENTER, type EngineEvent, type MotionSegment, type StsTimeBucket } from '../engine'
import { craneWorkOn, type CraneLog, type CraneWork } from '../modules/craneWork'

export interface CraneWorkReader {
  /** Every crane that has started a work package, by id. `events`: the live log (a new run or a restore brings a new array). */
  cranes(events: readonly EngineEvent[]): ReadonlyMap<string, CraneLog>
  /** What the cranes did on one vessel. */
  vessel(events: readonly EngineEvent[], vesselId: string): CraneWork[]
}

export function createCraneWorkReader(): CraneWorkReader {
  let log: readonly EngineEvent[] | null = null
  let read = 0
  let cranes = new Map<string, CraneLog>()

  function start(stsId: string, vesselId: string, packageId: string, t: number): void {
    let c = cranes.get(stsId)
    if (!c) cranes.set(stsId, (c = { stsId, startS: t, spans: [{ bucket: 'cycle', fromS: t }], booms: [], moveTimes: [], twinTimes: [], pickedAt: new Map(), calls: [], packages: [] }))
    c.packages.push({ id: packageId, startS: t })
    const call = c.calls[c.calls.length - 1]
    if (call && call.vesselId === vesselId && call.doneS === null) return
    c.calls.push({ vesselId, startS: t, doneS: null, spans: [c.spans.length, null], moves: [c.moveTimes.length, null] })
  }

  function enter(c: CraneLog, bucket: StsTimeBucket, t: number, boxId?: string): void {
    const last = c.spans[c.spans.length - 1]
    if (last.bucket !== bucket || last.boxId !== boxId) c.spans.push(boxId === undefined ? { bucket, fromS: t } : { bucket, fromS: t, boxId })
  }

  function take(e: EngineEvent): void {
    if (e.type === 'WorkPackageStarted') start(e.payload.stsId, e.payload.vesselId, e.payload.packageId, e.t)
    const stsId = (e.payload as { stsId?: string }).stsId
    const c = stsId === undefined ? undefined : cranes.get(stsId)
    if (!c) return
    switch (e.type) {
      case 'StsGrounded':
      case 'StsLoaded':
        c.moveTimes.push(e.t)
        break
      case 'StsPicked':
        c.pickedAt.set(e.payload.containerId, e.t)
        if (e.payload.twin) {
          c.pickedAt.set(e.payload.twin.containerId, e.t)
          c.twinTimes.push(e.t)
        }
        break
      case 'StsLoadPicked':
        c.pickedAt.set(e.payload.containerId, e.t)
        break
      case 'StsMoveStarted':
      case 'StsLoadStarted':
        // a boom turn planned inside the cycle, to pass a vessel's bridge (as `stsProductivity` counts it)
        for (const s of (e.payload.segments ?? []) as MotionSegment[]) if (s.axis === 'boom') c.booms.push({ fromS: s.t0, toS: s.t1 })
        break
      case 'StsBoomCompleted': {
        // back to what it was before the boom turned: finished with its vessel, or at work
        const before = c.spans[c.spans.length - 2]
        enter(c, before?.bucket === 'done' ? 'done' : 'cycle', e.t)
        break
      }
    }
    const bucket = STS_BUCKET_ENTER[e.type]
    if (!bucket) return
    enter(c, bucket, e.t, e.type === 'StsWaitingForBox' ? e.payload.containerId : undefined)
    const call = c.calls[c.calls.length - 1]
    if (bucket === 'done' && call && call.doneS === null) {
      // on its way to the next vessel, until a package starts there
      call.doneS = e.t
      call.spans[1] = c.spans.length - 1
      call.moves[1] = c.moveTimes.length
    }
  }

  function catchUp(events: readonly EngineEvent[]): ReadonlyMap<string, CraneLog> {
    if (events !== log || events.length < read) {
      log = events
      read = 0
      cranes = new Map()
    }
    for (; read < events.length; read++) take(events[read])
    return cranes
  }

  return {
    cranes: catchUp,
    vessel: (events, vesselId) => [...catchUp(events).values()].flatMap((c) => craneWorkOn(c, vesselId) ?? []),
  }
}
