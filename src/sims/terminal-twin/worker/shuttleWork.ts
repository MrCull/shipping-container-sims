/**
 * Reads each shuttle's time, jobs and driving from the event log, for the shuttle pages (`modules/shuttles.ts`). The info
 * window asks once a second, so a read only walks the events since the last one.
 */
import { parsePlaceId, type EngineEvent, type MotionSegment } from '../engine'
import type { ShuttleActivity, ShuttleLog } from '../modules/shuttles'

export interface ShuttleWorkReader {
  /** Every shuttle that has done anything, by id. `events`: the live log (a new run or a restore brings a new array). */
  shuttles(events: readonly EngineEvent[]): ReadonlyMap<string, ShuttleLog>
}

/** Metres driven, as the KPIs count them: along the quay plus across it. */
const metres = (segments: readonly MotionSegment[]): number => segments.reduce((n, s) => (s.axis === 'x' || s.axis === 'z' ? n + Math.abs(s.to - s.from) : n), 0)

export function createShuttleWorkReader(): ShuttleWorkReader {
  let log: readonly EngineEvent[] | null = null
  let read = 0
  let shuttles = new Map<string, ShuttleLog>()
  /** Boxes a crane has set on the quay and no shuttle has brought to the yard: a job for one of them goes to the yard. */
  let offShip = new Set<string>()

  function logOf(id: string): ShuttleLog {
    let s = shuttles.get(id)
    if (!s) shuttles.set(id, (s = { id, spans: [{ activity: 'idle', fromS: 0 }], jobs: [], drives: [] }))
    return s
  }

  function enter(s: ShuttleLog, activity: ShuttleActivity, t: number): void {
    const last = s.spans[s.spans.length - 1]
    if (last.activity === activity) return
    // a state that lasted no time (free between two jobs that follow at once) leaves no trace
    if (last.fromS === t && s.spans.length > 1) {
      s.spans.pop()
      enter(s, activity, t)
    } else if (last.fromS === t) last.activity = activity
    else s.spans.push({ activity, fromS: t })
  }

  function take(e: EngineEvent): void {
    if (e.type === 'StsGrounded') offShip.add(e.payload.containerId)
    const shcId = e.type.startsWith('Shc') ? (e.payload as { shcId?: string }).shcId : undefined
    if (shcId === undefined) return
    const s = logOf(shcId)
    const job = s.jobs[s.jobs.length - 1]
    const { segments } = e.payload as { segments?: MotionSegment[] }
    if (segments) {
      // the motion that led up to this event, so the box on board is the one from before it
      const m = metres(segments)
      if (m > 0) s.drives.push({ t: e.t, m, loaded: job !== undefined && job.pickedS !== null && job.droppedS === null })
    }
    switch (e.type) {
      case 'ShcJobAssigned': {
        const { containerId, groundPositionId, wtpPadId, departAt } = e.payload
        s.jobs.push({
          boxIds: [...(e.subjects.containers ?? [containerId])],
          toYard: offShip.has(containerId),
          groundPositionId,
          pads: wtpPadId ? [{ id: parsePlaceId(wtpPadId).placeId, fromS: e.t }] : [],
          startS: e.t,
          pickedS: null,
          droppedS: null,
          endS: null,
        })
        enter(s, 'wait', e.t)
        enter(s, 'fetch', departAt)
        break
      }
      case 'ShcRoutingToParking':
        enter(s, 'fetch', e.t)
        break
      case 'ShcPicked':
      case 'ShcPickedAtWtp':
        job.pickedS = e.t
        enter(s, 'carry', e.t)
        break
      case 'ShcQueued':
        enter(s, e.payload.loaded ? 'wait' : 'idle', e.t)
        break
      case 'ShcQueueDeparted':
        job.pads.push({ id: parsePlaceId(e.payload.wtpPadId).placeId, fromS: e.t })
        break
      case 'ShcRoutingLoaded':
        enter(s, 'carry', e.t)
        break
      case 'ShcDroppedAtWtp':
      case 'ShcDroppedAtGround':
        job.droppedS = e.t
        for (const id of job.boxIds) offShip.delete(id)
        break
      case 'ShcCleared':
        job.endS = e.t
        enter(s, 'idle', e.t)
        break
      case 'ShcParked':
        enter(s, 'idle', e.t)
        break
    }
  }

  return {
    shuttles(events) {
      if (events !== log || events.length < read) {
        log = events
        read = 0
        shuttles = new Map()
        offShip = new Set()
      }
      for (; read < events.length; read++) take(events[read])
      return shuttles
    },
  }
}
