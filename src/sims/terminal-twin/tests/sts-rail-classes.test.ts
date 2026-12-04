/** #417 (spec #355 stage 1): every STS rail-wait second classified by what the waiting and the blocking crane were doing. */
import { describe, expect, it } from 'vitest'
import { assertRailTotals, formatStsRailClasses, stsProductivity, stsRailClasses } from '../engine'
import type { EngineEvent } from '../engine'

const ev = (t: number, type: string, payload: Record<string, unknown>): EngineEvent =>
  ({ id: t, seq: t, t, type, causedBy: null, subjects: {}, payload }) as unknown as EngineEvent

const rel = (t: number, packageId: string, stsId: string, kind: string, vesselId = 'V1', bay = 10) =>
  ev(t, 'WorkPackageReleased', { packageId, stsId, vesselId, kind, section: 'hold', bay, moves: 1, ahead: 0 })
const start = (t: number, packageId: string, stsId: string, kind: string, vesselId = 'V1') =>
  ev(t, 'WorkPackageStarted', { packageId, stsId, vesselId, kind, moves: 1, leadTimeS: 0 })
const done = (t: number, packageId: string, stsId: string, kind: string, vesselId = 'V1') =>
  ev(t, 'WorkPackageCompleted', { packageId, stsId, vesselId, kind, moves: 1, durationS: 0 })
const rail = (t: number, stsId: string, blockedBy: string) => ev(t, 'StsWaitingForRail', { stsId, targetX: 0, blockedBy })
const move = (t: number, stsId: string) => ev(t, 'StsMoveStarted', { stsId, vesselId: 'V1', containerIds: [], segments: [] })
const split = (t: number, vesselId: string, assignments: { stsId: string; bays: number[] }[]) =>
  ev(t, 'DecisionResolved', { correlationId: 'c', decisionPoint: 'cranePlan', version: 2, outcome: 'ok', handler: 'x', request: { vesselId }, reply: { cranes: assignments } })

const cls = (r: ReturnType<typeof stsRailClasses>, waiting: string, blocker: string, vessel: string, preStart = false) =>
  r.classes.find((c) => c.waiting === waiting && c.blocker === blocker && c.vessel === vessel && c.preStart === preStart)

describe('stsRailClasses', () => {
  it('splits a wait at a re-emit and charges each slice to the crane blocking at that time', () => {
    const log = [
      rel(0, 'P1', 'S1', 'load'),
      rel(0, 'P2', 'S2', 'discharge'),
      rel(0, 'P3', 'S3', 'discharge', 'V2'),
      start(0, 'P1', 'S1', 'load'),
      start(0, 'P2', 'S2', 'discharge'),
      start(0, 'P3', 'S3', 'discharge', 'V2'),
      rail(100, 'S1', 'S2'),
      rail(160, 'S1', 'S3'),
      move(200, 'S1'),
    ]
    const r = stsRailClasses(log, 300)
    expect(r.totalS).toBe(100)
    expect(cls(r, 'load', 'discharge', 'same')).toMatchObject({ seconds: 60, count: 1 })
    expect(cls(r, 'load', 'discharge', 'other')).toMatchObject({ seconds: 40, count: 1 })
    expect(r.gate).toMatchObject({ seconds: 60, share: 0.6 })
  })

  it('splits a wait again when the blocker changes package mid-wait, and calls a blocker with no package idle', () => {
    const log = [
      rel(0, 'P1', 'S1', 'load'),
      rel(0, 'P2', 'S2', 'discharge'),
      rel(0, 'P4', 'S2', 'hatch-replace'),
      start(0, 'P1', 'S1', 'load'),
      start(0, 'P2', 'S2', 'discharge'),
      rail(100, 'S1', 'S2'),
      done(130, 'P2', 'S2', 'discharge'),
      start(150, 'P4', 'S2', 'hatch-replace'),
      move(200, 'S1'),
    ]
    const r = stsRailClasses(log, 300)
    expect(cls(r, 'load', 'discharge', 'same')?.seconds).toBe(30)
    expect(cls(r, 'load', 'idle', 'n/a')?.seconds).toBe(20)
    expect(cls(r, 'load', 'hatch-replace', 'same')?.seconds).toBe(50)
    expect(r.totalS).toBe(100)
  })

  it('charges a wait between packages to the next package the waiting crane starts, flagged pre-start', () => {
    const log = [
      rel(0, 'P1', 'S1', 'discharge'),
      rel(0, 'P2', 'S2', 'discharge'),
      rel(0, 'P3', 'S1', 'load'),
      start(0, 'P1', 'S1', 'discharge'),
      start(0, 'P2', 'S2', 'discharge'),
      done(90, 'P1', 'S1', 'discharge'),
      rail(100, 'S1', 'S2'),
      start(170, 'P3', 'S1', 'load'),
      move(200, 'S1'),
    ]
    const r = stsRailClasses(log, 300)
    expect(cls(r, 'load', 'discharge', 'same', true)?.seconds).toBe(70)
    expect(cls(r, 'load', 'discharge', 'same', false)?.seconds).toBe(30)
    expect(r.gate.seconds).toBe(100) // pre-start counts toward the gate
  })

  it('keeps quay-end as its own blocker class with no vessel', () => {
    const log = [rel(0, 'P1', 'S1', 'discharge'), start(0, 'P1', 'S1', 'discharge'), rail(50, 'S1', 'quay-end'), move(80, 'S1')]
    const r = stsRailClasses(log, 100)
    expect(cls(r, 'discharge', 'quay-end', 'n/a')?.seconds).toBe(30)
  })

  it('runs a wait still open at --until to --until, and matches the rail bucket of the time breakdown', () => {
    const log = [
      rel(0, 'P1', 'S1', 'load', 'V1', 12),
      rel(0, 'P2', 'S2', 'discharge'),
      split(0, 'V1', [
        { stsId: 'S1', bays: [12, 14, 16] },
        { stsId: 'S2', bays: [18, 20] },
      ]),
      start(0, 'P1', 'S1', 'load'),
      start(0, 'P2', 'S2', 'discharge'),
      rail(400, 'S1', 'S2'),
      move(900, 'S1'), // after --until: ignored
    ]
    const r = stsRailClasses(log, 500)
    expect(r.totalS).toBe(100)
    expect(r.railBucketS).toBe(stsProductivity(log, 500).total.buckets.rail)
    expect(r.gate.seconds).toBe(100)
    expect(r.lowestBay).toMatchObject({ seconds: 100, share: 1 }) // bay 12 is the lowest of S1's range
    expect(r.cranes[0]).toMatchObject({ stsId: 'S1', seconds: 100 })
    expect(() => assertRailTotals(r)).not.toThrow()
  })

  it('the totals check fails loudly when the classified seconds differ from the rail bucket', () => {
    const log = [rel(0, 'P1', 'S1', 'load'), start(0, 'P1', 'S1', 'load'), rail(10, 'S1', 'quay-end')]
    const r = stsRailClasses(log, 20)
    expect(() => assertRailTotals({ ...r, railBucketS: r.railBucketS + 5 })).toThrow(/rail/)
  })

  it('prints the class table, the top cranes, the gate share and the lowest-bay share', () => {
    const log = [rel(0, 'P1', 'S1', 'load'), rel(0, 'P2', 'S2', 'discharge'), start(0, 'P1', 'S1', 'load'), start(0, 'P2', 'S2', 'discharge'), rail(10, 'S1', 'S2')]
    const text = formatStsRailClasses(stsRailClasses(log, 20))
    expect(text).toMatch(/load\s+discharge\s+same/)
    expect(text).toMatch(/Top cranes/)
    expect(text).toMatch(/Gate share: 100\.0%/)
    expect(text).toMatch(/Lowest-bay share/)
  })
})
