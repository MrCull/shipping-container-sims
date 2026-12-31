/** `balanced-stack-first` pad selection: the block `balanced` picks, and in it the row nearest the stacks first. London Gateway uses it. */
import { describe, expect, it } from 'vitest'
import { createSimulation, getStrategy, laneGraphOf, parsePlaceId, type WtpPadSelectionRequest } from '../engine'
import { presets, SMALL_PRESET_NAME } from '../terminals/presets'

type Pad = WtpPadSelectionRequest['wtpPads'][number]
type Taken = Partial<Pick<Pad, 'occupiedBy' | 'claimedBy'>>

/** Two blocks of two columns: front row at Z 0, rear row at Z 18. The box stands at X 0, nearest column 1 of B01. */
function ask(taken: Record<string, Taken> = {}, blockLoad?: WtpPadSelectionRequest['blockLoad']): string | null {
  const wtpPads: Pad[] = ['B01', 'B02'].flatMap((blockId, b) =>
    [0, 18].flatMap((z) => [1, 2].map((col) => ({ id: `${blockId}-${z === 0 ? 'front' : 'rear'}${col}`, blockId, x: b * 40 + col * 7, z, occupiedBy: null, claimedBy: null }))),
  )
  const payload: WtpPadSelectionRequest = {
    shcId: 'S', jobId: 'J', containerId: 'C', stsId: 'STS01', groundPositionId: 'G', x: 0, z: -50,
    wtpPads: wtpPads.map((p) => ({ ...p, ...taken[p.id] })),
    ...(blockLoad ? { blockLoad } : {}),
  }
  const reply = getStrategy('wtpPadSelection', 'balanced-stack-first')({ correlationId: 't', decisionPoint: 'wtpPadSelection', version: 1, t: 0, payload }, undefined as never)
  return (reply as { wtpPadId: string | null }).wtpPadId
}
const box: Taken = { occupiedBy: 'X' }

describe('balanced-stack-first', () => {
  it('fills the row nearest the stacks, then the row in front of it', () => {
    expect(ask()).toBe('B01-rear1')
    expect(ask({ 'B01-rear1': box })).toBe('B01-rear2')
    expect(ask({ 'B01-rear1': box, 'B01-rear2': { claimedBy: 'S2' } })).toBe('B01-front1')
  })

  it('drives over a standing box only when no other rear pad is free', () => {
    expect(ask({ 'B01-front1': box })).toBe('B01-rear2')
    expect(ask({ 'B01-front1': box, 'B01-rear2': box })).toBe('B01-rear1')
  })

  it('puts a box in front of one already there rather than in front of a pad another SHC is on its way to', () => {
    expect(ask({ 'B01-rear1': { claimedBy: 'S2' }, 'B01-rear2': box })).toBe('B01-front2')
  })

  it('leaves the choice of block to `balanced`, and says so when nothing is free', () => {
    expect(ask({}, { B01: { fill: 0.9, queued: 0 }, B02: { fill: 0.3, queued: 0 } })).toBe('B02-rear1')
    expect(ask(Object.fromEntries(['B01', 'B02'].flatMap((b) => ['front1', 'front2', 'rear1', 'rear2'].map((p) => [`${b}-${p}`, box]))))).toBeNull()
  })
})

describe('presets', () => {
  it('is on at London Gateway only', () => {
    for (const [name, build] of Object.entries(presets))
      expect(build().decisions?.points?.wtpPadSelection?.strategy, name).toBe(name.startsWith('London Gateway') ? 'balanced-stack-first' : 'balanced')
  })

  it('sends most discharge to the rear row in a run, with no broken rule', () => {
    const config = presets[SMALL_PRESET_NAME]({ movesScale: 0.5 })
    config.decisions!.points!.wtpPadSelection = { strategy: 'balanced-stack-first' }
    const sim = createSimulation(config)
    sim.runUntil({ time: 3 * 3600 })
    const rowOf = new Map(laneGraphOf(config).pads.map((p) => [p.id, p.row]))
    const rows = [0, 0]
    for (const e of sim.eventLog()) if (e.type === 'ShcDroppedAtWtp') rows[rowOf.get(parsePlaceId(e.payload.wtpPadId).placeId)!]++
    expect(rows[0] + rows[1]).toBeGreaterThan(20)
    expect(rows[1]).toBeGreaterThan(rows[0])
    expect(sim.firstError).toBeNull()
  })
})
