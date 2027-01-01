/** Where an export box was while a quay crane waited for it (#654): the pure breakdown of one wait. */
import { describe, expect, it } from 'vitest'
import { createSimulation, type EngineEvent } from '../engine'
import { craneBoxWait, type CraneBoxWait } from '../modules/craneBoxWait'
import { fixtures } from '../scenario/fixtures'
import { createEngineHost } from '../worker/engineHost'
import type { WorkerRequest } from '../worker/protocol'

/** Events in processing order; ids can be given to differ from it. */
function logOf(rows: [t: number, type: string, payload: Record<string, unknown>, id?: number][]): EngineEvent[] {
  return rows.map(([t, type, payload, id], seq) => ({ id: id ?? seq, seq, t, type, causedBy: null, subjects: {}, payload }) as unknown as EngineEvent)
}
const SHIP = { stsId: 'S1', containerId: 'L1' }
const ASC = { ascId: 'A1', jobId: 'J1', containerId: 'L1' }
const SHC = { shcId: 'H1', jobId: 'J7', containerId: 'L1' }
const inYard = () => ({ kind: 'yardSlot' as const, id: 'B1:01-1-1' })

/** 90 s: 10 in the stack, 10 on the yard crane, 30 on the pad, 40 on the shuttle; the other crane is busy all along. */
const WAIT: Parameters<typeof logOf>[0] = [
  [50, 'AscJobAssigned', { ...ASC }],
  [100, 'StsWaitingForBox', SHIP],
  [101, 'AscRoutingToStack', ASC],
  [105, 'AscRetrieved', { ...ASC, containerId: 'X', yardSlotId: 'Y' }],
  [110, 'AscRetrieved', { ...ASC, yardSlotId: 'B1:01-1-1' }],
  [112, 'StsPicked', { stsId: 'S2', containerId: 'D1' }],
  [120, 'AscDroppedAtWtp', { ...ASC, wtpPadId: 'P1' }],
  [121, 'ShcJobAssigned', SHC],
  [150, 'ShcPickedAtWtp', { ...SHC, wtpPadId: 'P1' }],
  [190, 'ShcDroppedAtGround', { ...SHC, groundPositionId: 'G1', x: 0 }],
  [190, 'StsBoxWaitEnded', { ...SHIP, waitedS: 90 }],
]
const spansOf = (w: ReturnType<typeof craneBoxWait>) => w!.spans.map((s) => [s.place, s.toS - s.fromS])
const without = (type: string) => logOf(WAIT.filter((r) => r[1] !== type))

describe('craneBoxWait', () => {
  it('splits a wait of 90 s exactly, whichever of its events or its crane asks', () => {
    for (const of of [{ eventId: 1 }, { eventId: 10 }, { stsId: 'S1' }]) {
      const w = craneBoxWait(logOf(WAIT), 500, of, inYard)
      expect(spansOf(w)).toEqual([['yard', 10], ['yardCrane', 10], ['pad', 30], ['shuttle', 40]])
      expect(w).toMatchObject({ stsId: 'S1', containerId: 'L1', openedBy: { eventId: 1, seq: 1 }, fromS: 100, toS: 190, open: false, misfits: [], countedS: null })
    }
  })

  it('knows nothing later than the displayed time', () => {
    const w = craneBoxWait(logOf(WAIT), 165, { eventId: 1 }, inYard)!
    expect(w).toMatchObject({ toS: 165, open: true })
    expect(spansOf(w)).toEqual([['yard', 10], ['yardCrane', 10], ['pad', 30], ['shuttle', 15]])
    expect(JSON.stringify(w)).not.toContain('G1')
    expect(craneBoxWait(logOf(WAIT), 165, { eventId: 10 }, inYard)).toBeNull()
    expect(craneBoxWait(logOf(WAIT), 99, { stsId: 'S1' }, inYard)).toBeNull()
  })

  it('starts inside a stay on a pad', () => {
    const log = logOf([WAIT[4], WAIT[6], [130, 'StsWaitingForBox', SHIP], ...WAIT.slice(8, 10), [190, 'StsBoxWaitEnded', { ...SHIP, waitedS: 60 }]])
    const w = craneBoxWait(log, 500, { stsId: 'S1' }, () => null)!
    expect(w.spans).toMatchObject([{ place: 'pad', at: { kind: 'wtpPad', id: 'P1' }, fromS: 130, toS: 150, eventId: 1 }, { place: 'shuttle', fromS: 150, toS: 190 }])
  })

  it('calls the time around a missing step unknown, and names the event that does not fit', () => {
    const w = craneBoxWait(without('AscDroppedAtWtp'), 500, { stsId: 'S1' }, inYard)!
    expect(spansOf(w)).toEqual([['yard', 10], ['unknown', 40], ['shuttle', 40]])
    expect(w.misfits.map((m) => m.type)).toEqual(['ShcPickedAtWtp'])
    const late = craneBoxWait(without('ShcDroppedAtGround'), 500, { stsId: 'S1' }, inYard)!
    expect(spansOf(late)).toEqual([['yard', 10], ['yardCrane', 10], ['pad', 30], ['unknown', 40]])
    expect(late.misfits.map((m) => m.type)).toEqual(['StsBoxWaitEnded'])
    expect(spansOf(craneBoxWait(logOf(WAIT), 500, { stsId: 'S1' }, () => null))[0]).toEqual(['unknown', 10])
  })

  it('does not take a set-down by another job or machine for the end of a lift', () => {
    const other = logOf(WAIT.map((r) => (r[1] === 'AscDroppedAtWtp' ? [r[0], r[1], { ...r[2], jobId: 'J2' }] : r)))
    const w = craneBoxWait(other, 500, { stsId: 'S1' }, inYard)!
    expect(spansOf(w)).toEqual([['yard', 10], ['unknown', 10], ['pad', 30], ['shuttle', 40]])
    expect(w.misfits.map((m) => m.type)).toEqual(['AscDroppedAtWtp'])
  })

  it('puts a box that was dug out of the way back in the yard', () => {
    const log = logOf([
      [0, 'StsWaitingForBox', SHIP],
      [10, 'AscRetrieved', { ...ASC, jobId: 'R', rehandle: true, yardSlotId: 'a' }],
      [25, 'AscStacked', { ...ASC, jobId: 'R', rehandle: true, yardSlotId: 'b' }],
    ])
    const w = craneBoxWait(log, 60, { stsId: 'S1' }, inYard)!
    expect(w.spans.map((s) => [s.place, s.at?.id, s.toS - s.fromS])).toEqual([['yard', 'B1:01-1-1', 10], ['yardCrane', 'A1', 15], ['yard', 'b', 35]])
  })

  it('takes events of one instant in the order they were processed, not by their id, and a transfer in no time as nothing', () => {
    const log = logOf([
      [0, 'StsWaitingForBox', SHIP, 90],
      [20, 'AscRetrieved', { ...ASC, yardSlotId: 'a' }, 80],
      [20, 'AscDroppedAtWtp', { ...ASC, wtpPadId: 'P1' }, 70],
      [20, 'ShcPickedAtWtp', { ...SHC, wtpPadId: 'P1' }, 60],
      [50, 'ShcDroppedAtGround', { ...SHC, groundPositionId: 'G1', x: 0 }, 50],
      [55, 'StsBoxWaitEnded', { ...SHIP, waitedS: 55 }, 40],
    ])
    const w = craneBoxWait(log, 100, { eventId: 40 }, inYard)!
    expect(spansOf(w)).toEqual([['yard', 20], ['shuttle', 30], ['quay', 5]])
    expect(w.misfits).toEqual([])
  })

  it('keeps two waits of one crane for one box apart, and says when the crane counted another time', () => {
    const log = logOf([...WAIT, [200, 'StsWaitingForBox', SHIP], [230, 'StsBoxWaitEnded', { ...SHIP, waitedS: 31 }]])
    expect(craneBoxWait(log, 500, { eventId: 1 }, inYard)).toMatchObject({ toS: 190, countedS: null })
    const second = craneBoxWait(log, 500, { eventId: 12 }, inYard)!
    expect(second).toMatchObject({ openedBy: { eventId: 11, seq: 11 }, fromS: 200, toS: 230, countedS: 31 })
    expect(spansOf(second)).toEqual([['quay', 30]])
  })

  it('accounts for every second of every wait in a real run, with no missing step', async () => {
    const host = createEngineHost()
    const call = async (req: WorkerRequest): Promise<unknown> => {
      const reply = await host.handle({ ...req, rid: 1 })
      if (!reply.ok) throw new Error(reply.error)
      return reply.result
    }
    const config = fixtures['load-1sts-10-boxes-1block']
    const sim = createSimulation(config, {}, { seed: 1 })
    sim.runUntil()
    const openings = sim.eventLog().filter((e) => e.type === 'StsWaitingForBox')
    expect(openings.length).toBeGreaterThan(0)
    await call({ op: 'load', config, seed: 1 })
    await call({ op: 'run', condition: {} })
    for (const e of openings) {
      const w = (await call({ op: 'query', kind: 'craneBoxWait', id: `event:${e.id}` })) as CraneBoxWait
      expect(w.misfits).toEqual([])
      expect(w.countedS).toBeNull()
      expect(w.spans.map((s) => s.place)).not.toContain('unknown')
      expect(w.spans.reduce((sum, s) => sum + s.toS - s.fromS, 0)).toBeCloseTo(w.toS - w.fromS, 9)
    }
  })
})
