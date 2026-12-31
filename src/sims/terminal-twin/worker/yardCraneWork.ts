/**
 * Reads the yard cranes' time, the boxes in and out and the trucks at the blocks from the event log, for the yard crane pages
 * (`modules/yardCranes.ts`) and the yard pages (`modules/yardBlocks.ts`). The window asks once
 * a second, so a read only walks the events since the last one.
 */
import { isLandPadId, type EngineEvent } from '../engine'
import { jobNumber, type TruckStay, type YardCraneLog, type YardLog, type YardSpan, type YardTask } from '../modules/yardCraneWork'

const emptyLog = (): YardLog => ({ cranes: new Map(), padAt: new Map(), stallAt: new Map(), calledAt: new Map(), digs: new Map(), numbers: [], flows: new Map(), stays: [], berthed: new Map(), givenAt: new Map(), truckCameAt: new Map(), truckInAt: new Map(), truckBoxes: [], truckOf: new Map() })

/** `events`: the live log (a new run or a restore brings a new array). */
export function createYardCraneReader(): (events: readonly EngineEvent[]) => YardLog {
  let log: readonly EngineEvent[] | null = null
  let read = 0
  let out = emptyLog()
  /** Boxes that stand at a WSTP or on a truck: the next job on one takes it into the stack, any other job out of it. */
  let arriving = new Set<string>()
  /** Which wanted box each box in the way was last dug out for. */
  let digFor = new Map<string, string>()
  /** The stay of each truck that has a truck bay now. */
  let stay = new Map<string, TruckStay>()

  function craneOf(id: string): YardCraneLog {
    let c = out.cranes.get(id)
    if (!c) out.cranes.set(id, (c = { spans: [], digTimes: [] }))
    return c
  }

  function seen(jobId: string, t: number): void {
    const n = jobNumber(jobId)
    if (n > (out.numbers[out.numbers.length - 1]?.n ?? 0)) out.numbers.push({ n, t })
  }

  function flowOf(blockId: string) {
    let f = out.flows.get(blockId)
    if (!f) out.flows.set(blockId, (f = { ins: [], outs: [] }))
    return f
  }

  function take(e: EngineEvent): void {
    switch (e.type) {
      case 'ShcDroppedAtWtp':
        for (const { containerId } of e.payload.twin ? [e.payload, e.payload.twin] : [e.payload]) {
          out.padAt.set(containerId, e.t)
          arriving.add(containerId)
        }
        break
      case 'TruckArrived':
        for (const leg of e.payload.legs) {
          out.truckOf.set(leg.containerId, e.payload.truckId)
          if (leg.kind === 'drop') arriving.add(leg.containerId)
          else out.truckCameAt.set(leg.containerId, e.t)
        }
        break
      case 'TruckGateIn':
        out.truckInAt.set(e.payload.truckId, e.t)
        break
      case 'LandCarrierDropped':
        if (isLandPadId(e.payload.to)) {
          out.padAt.set(e.payload.containerId, e.t)
          arriving.add(e.payload.containerId)
        }
        break
      case 'AscDroppedAtWtp': {
        const truckId = out.truckOf.get(e.payload.containerId)
        if (truckId !== undefined && isLandPadId(e.payload.wtpPadId)) out.truckBoxes.push({ blockId: e.payload.blockId, truckId, readyS: e.t })
        break
      }
      case 'TruckAtStall':
        out.stallAt.set(e.payload.truckId, e.t)
        stay.get(e.payload.truckId)!.atS = e.t
        break
      case 'TruckStallAssigned': {
        const { truckId, blockId, stallId } = e.payload
        const s: TruckStay = { truckId, blockId, stallId, keptS: e.t, atS: null, doneS: null, leftS: null }
        stay.set(truckId, s)
        out.stays.push(s)
        break
      }
      case 'TruckInterchangeDone':
        stay.get(e.payload.truckId)!.doneS = e.t
        break
      case 'TruckRoutingToExit':
      case 'TruckRoutingToTrack':
        stay.get(e.payload.truckId)!.leftS = e.t
        stay.delete(e.payload.truckId)
        break
      case 'VesselBerthed':
        out.berthed.set(e.payload.vesselId, { fromS: e.t, toS: null })
        break
      case 'VesselWorkComplete': {
        const b = out.berthed.get(e.payload.vesselId)
        if (b) b.toS = e.t
        break
      }
      case 'EmptiesAllocated':
        for (const id of e.payload.containerIds) out.givenAt.set(id, e.t)
        break
      case 'AscRetrieved':
        if (!e.payload.rehandle) flowOf(e.payload.blockId).outs.push(e.t)
        break
      case 'DecisionResolved':
        if (e.payload.decisionPoint === 'stsGroundPosition' && e.payload.request.direction === 'load' && e.payload.reply.groundPositionId !== null) out.calledAt.set(e.payload.request.containerId, e.t)
        break
      case 'RehandleRequired':
        seen(e.payload.jobId, e.t)
        out.digs.set(e.payload.jobId, { t: e.t, boxIds: e.payload.blockerIds })
        for (const id of e.payload.blockerIds) digFor.set(id, e.payload.containerId)
        break
      case 'AscJobAssigned': {
        const { ascId, jobId, containerId: boxId, rehandle } = e.payload
        const landPad = isLandPadId(e.payload.wtpPadId)
        const truckId = e.payload.truckId ?? (landPad ? (out.truckOf.get(boxId) ?? null) : null)
        seen(jobId, e.t)
        const inwards = !rehandle && arriving.delete(boxId)
        const task: YardTask = rehandle ? 'dig' : truckId !== null ? (inwards ? 'unload' : 'load') : landPad ? (inwards ? 'offTrain' : 'toTrain') : inwards ? 'stack' : 'fetch'
        craneOf(ascId).spans.push({ task, fromS: e.t, toS: null, jobId, boxId, truckId, forBoxId: rehandle ? (digFor.get(boxId) ?? null) : null })
        break
      }
      case 'AscYieldAssigned':
        craneOf(e.payload.ascId).spans.push({ task: 'clear', fromS: e.t, toS: null, jobId: null, boxId: null, truckId: null, forBoxId: null })
        break
      case 'AscStacked':
        if (e.payload.rehandle) craneOf(e.payload.ascId).digTimes.push(e.t)
        else flowOf(e.payload.blockId).ins.push(e.t)
        break
      case 'AscReady': {
        const { spans } = craneOf(e.payload.ascId)
        const last: YardSpan | undefined = spans[spans.length - 1]
        if (last && last.toS === null) last.toS = e.t
        break
      }
    }
  }

  return (events) => {
    if (events !== log || events.length < read) {
      log = events
      read = 0
      out = emptyLog()
      arriving = new Set()
      digFor = new Map()
      stay = new Map()
    }
    for (; read < events.length; read++) take(events[read])
    return out
  }
}
