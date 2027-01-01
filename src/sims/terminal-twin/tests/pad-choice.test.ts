/** Why a pad was chosen, and what another rule takes for the same request (#656). */
import { describe, expect, it } from 'vitest'
import { createSimulation, getStrategy, type DecisionsConfig, type EventOf, type ShcDispatchPad, type WtpPadSelectionRequest } from '../engine'
import { recordedPad, runWeights, scorePads, startRule, type PadRule } from '../modules/padChoice'
import { fixtures } from '../scenario/fixtures'

const pad = (id: string, x: number, over: Partial<ShcDispatchPad> = {}): ShcDispatchPad => ({ id, blockId: id, x, z: 0, occupiedBy: null, claimedBy: null, ...over })
const request = (wtpPads: ShcDispatchPad[], blockLoad?: WtpPadSelectionRequest['blockLoad']): WtpPadSelectionRequest => ({ shcId: 'S1', jobId: 'J1', containerId: 'C1', stsId: 'Q1', groundPositionId: 'G1', x: 0, z: 0, wtpPads, ...(blockLoad ? { blockLoad } : {}) })
const balanced = (fill = 6000, queued = 60): PadRule => ({ name: 'balanced', weights: { BALANCED_FILL_M: fill, BALANCED_QUEUED_M: queued } })
const nearest: PadRule = { ...balanced(), name: 'nearest-box' }
const totals = (req: WtpPadSelectionRequest, rule: PadRule) => scorePads(req, rule).rows.map((r) => [r.id, Math.round(r.totalM * 10) / 10])
const resolved = (req: WtpPadSelectionRequest, wtpPadId: string | null, handler: string) => ({ payload: { decisionPoint: 'wtpPadSelection', request: req, reply: { wtpPadId }, handler } }) as unknown as EventOf<'DecisionResolved'>

describe('what each free pad costs', () => {
  const two = request([pad('A', 100), pad('B', 150)], { A: { fill: 0.5, queued: 0 }, B: { fill: 0.48, queued: 0 } })

  it('adds the fill and the waiting jobs of the block, and another weight turns the choice', () => {
    expect([scorePads(two, balanced()).winner, totals(two, balanced())]).toEqual(['B', [['B', 3030], ['A', 3100]]])
    expect([scorePads(two, balanced(2000)).winner, totals(two, balanced(2000))]).toEqual(['A', [['A', 1100], ['B', 1110]]])
    expect([scorePads(two, nearest).winner, totals(two, nearest)]).toEqual(['A', [['A', 100], ['B', 150]]])
    // one job weighs as much as one point of fill
    const jobs = request([pad('A', 0), pad('B', 0)], { A: { fill: 0.5, queued: 1 }, B: { fill: 0.51, queued: 0 } })
    expect(totals(jobs, balanced())).toEqual([['A', 3060], ['B', 3060]])
  })

  it('goes through the list as the engine does, which no sorting can show', () => {
    const near = request([pad('A', 100), pad('B', 99.9999999994), pad('C', 99.9999999988)])
    expect(scorePads(request(near.wtpPads.slice(0, 2)), nearest)).toMatchObject({ winner: 'A', tie: true, rows: [{ id: 'B' }, { id: 'A' }] })
    expect(scorePads(near, nearest)).toMatchObject({ winner: 'C', tie: true })
    for (const name of ['nearest-box', 'balanced'] as const) expect(getStrategy('wtpPadSelection', name)({ payload: near } as never, undefined as never)).toEqual({ wtpPadId: 'C' })
    expect(scorePads(two, nearest).tie).toBe(false)
  })

  it('counts each pad that could not be chosen once', () => {
    const busy = request([
      pad('A', 1, { occupiedBy: 'BOX', claimedBy: 'S2' }),
      pad('B', 2, { claimedBy: 'block-full' }),
      // two pads behind the same shuttle
      pad('C', 3, { claimedBy: 'S2' }),
      pad('D', 4, { claimedBy: 'S2' }),
      pad('E', 5),
    ])
    expect(scorePads(busy, balanced())).toMatchObject({ winner: 'E', free: 1, excluded: { occupied: 1, full: 1, claimed: 2 } })
    expect(scorePads(request(busy.wtpPads.slice(0, 4)), balanced())).toMatchObject({ winner: null, free: 0, rows: [], tie: false })
  })

  it('adds nothing for a block without a record, and says so', () => {
    const scores = scorePads(request([pad('A', 10)], { B: { fill: 1, queued: 9 } }), balanced())
    expect(scores).toMatchObject({ loadMissing: true, rows: [{ load: null, fillM: 0, queuedM: 0, totalM: 10 }] })
    expect(scorePads(two, balanced()).loadMissing).toBe(false)
  })

  it('shows the five cheapest and any pad asked for', () => {
    const many = request(Array.from({ length: 9 }, (_, i) => pad(`P${i}`, 90 - i)))
    expect(scorePads(many, nearest, ['P0', null]).rows.map((r) => r.id)).toEqual(['P8', 'P7', 'P6', 'P5', 'P4', 'P0'])
  })
})

describe('the recorded answer', () => {
  const req = request([pad('A', 100), pad('B', 150)], { A: { fill: 0.5, queued: 0 }, B: { fill: 0.48, queued: 0 } })
  const run = (strategy: string, params?: Record<string, number>): DecisionsConfig => ({ points: { wtpPadSelection: { strategy, ...(params ? { params } : {}) } } })

  it('is explained with the numbers of the run, also when a fallback gave it', () => {
    expect(recordedPad(resolved(req, 'A', 'strategy:balanced'), run('balanced', { BALANCED_FILL_M: 2000 }))).toMatchObject({ padId: 'A', by: 'strategy', rule: { weights: { BALANCED_FILL_M: 2000, BALANCED_QUEUED_M: 60 } }, reproduced: true })
    // the params belong to another strategy, so the fallback ran with its own
    expect(recordedPad(resolved(req, 'B', 'fallback:balanced'), run('balanced-stack-first', { BALANCED_FILL_M: 2000 }))).toMatchObject({ by: 'fallback', rule: { weights: { BALANCED_FILL_M: 6000 } }, reproduced: true })
  })

  it('says when the numbers of the run give another pad', () => {
    expect(recordedPad(resolved(req, 'A', 'strategy:balanced'), undefined)).toMatchObject({ padId: 'A', reproduced: false })
  })

  it('claims no rule for an answer from outside or from a strategy that scores no pads', () => {
    expect(recordedPad(resolved(req, 'A', 'custom'), run('balanced'))).toEqual({ padId: 'A', by: 'custom', strategy: null, rule: null, reproduced: null })
    for (const s of ['first-free', 'balanced-stack-first']) expect(recordedPad(resolved(req, 'A', `strategy:${s}`), run(s))).toMatchObject({ strategy: s, rule: null, reproduced: null })
  })

  it('starts the trial from the recorded rule, or from the part of it that scores pads', () => {
    const stack = run('balanced-stack-first', { BALANCED_QUEUED_M: 5 })
    expect(startRule(recordedPad(resolved(req, 'B', 'strategy:balanced-stack-first'), stack), stack)).toEqual(balanced(6000, 5))
    expect(startRule(recordedPad(resolved(req, 'A', 'strategy:nearest-box'), run('nearest-box')), run('nearest-box')).name).toBe('nearest-box')
    expect(startRule(null, run('balanced', { BALANCED_QUEUED_M: 7 }))).toEqual(balanced(6000, 7))
    expect(runWeights('balanced', undefined)).toEqual(balanced().weights)
  })

  it('scores a reefer with the fill of the racks, not that of the whole block', () => {
    const c = structuredClone(fixtures['reefer-powered-rows'])
    Object.assign(c.yard!.blocks[0], { poweredRows: undefined, reeferRacks: 1, bays: 12 })
    const sim = createSimulation({ ...c, decisions: run('balanced') }, {}, { seed: 1 })
    sim.runUntil()
    const fills = sim.eventLog().flatMap((e) => {
      if (e.type !== 'DecisionResolved' || e.payload.decisionPoint !== 'wtpPadSelection') return []
      const { rows } = scorePads(e.payload.request, balanced())
      return [{ reefer: !!sim.query.container(e.payload.request.containerId).reefer, fill: rows[0].load!.fill, fillM: rows[0].fillM }]
    })
    const [reefer, plain] = [fills.filter((f) => f.reefer).pop()!, fills.filter((f) => !f.reefer).pop()!]
    expect(reefer.fill).not.toBeCloseTo(plain.fill, 2)
    expect(reefer.fillM).toBeCloseTo(6000 * reefer.fill, 6)
  })

  it.each(['balanced', 'nearest-box'])('matches every answer of a run with %s', (strategy) => {
    const c = fixtures['mixed-discharge-then-load']
    const decisions = { ...c.decisions, points: { ...c.decisions?.points, wtpPadSelection: { strategy } } }
    const sim = createSimulation({ ...c, decisions }, {}, { seed: 1 })
    sim.runUntil()
    const answers = sim.eventLog().flatMap((e) => (e.type === 'DecisionResolved' && e.payload.decisionPoint === 'wtpPadSelection' ? [recordedPad(e, decisions)] : []))
    expect(answers.length).toBeGreaterThan(5)
    expect(answers.every((a) => a?.reproduced)).toBe(true)
  })
})
