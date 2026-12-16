import { describe, expect, it } from 'vitest'
import { createSimulation } from '../engine'
import { fixtures } from '../scenario/fixtures'
import { buildVesselStatus, collectVesselStatusInput, formatCountdown, vesselStatusInputFromModel, type VesselStatusInput } from '../modules/vesselStatus'
import { SceneModel } from '../modules/sceneModel'
import { emptyDelta } from './delta'
import { createEngineHost } from '../worker/engineHost'
import type { WorkerRequest } from '../worker/protocol'
import { vesselLabelText } from '../modules/vesselCountdownLabels'
import { createFormatter } from '../i18n/format'

const base: VesselStatusInput = {
  status: 'scheduled',
  etaS: 600,
  berthAllocatedS: null,
  berthedS: null,
  departedS: null,
  firstMoveS: null,
  mooringS: 1800,
  moves: { total: 40, done: 0 },
  perSts: [],
}

describe('buildVesselStatus', () => {
  it('approaching: ETA countdown, operations start unknown', () => {
    const s = buildVesselStatus(base, 100)
    expect(s.phase).toBe('approaching')
    expect(s.etaS).toBe(600)
    expect(s.etaCountdownS).toBe(500)
    expect(s.opsStartS).toBeNull()
    expect(s.countdownS).toBeNull()
    expect(s.label).toEqual({ phase: 'approaching', countdownS: 500 })
  })

  it('waiting for berth: no estimate, so no countdown', () => {
    const s = buildVesselStatus({ ...base, status: 'at-anchorage' }, 700)
    expect(s.phase).toBe('waiting')
    expect(s.opsStartS).toBeNull()
    expect(s.countdownS).toBeNull()
    expect(s.etaCountdownS).toBeNull()
    expect(s.label?.phase).toBe('waiting')
  })

  it('mooring: operations start is berth allocation plus the mooring time, counted down', () => {
    const input = { ...base, status: 'mooring' as const, berthAllocatedS: 100 }
    const s = buildVesselStatus(input, 400)
    expect(s.phase).toBe('mooring')
    expect(s.opsStartS).toBe(1900)
    expect(s.opsStartEstimated).toBe(true)
    expect(s.countdownS).toBe(1500)
    expect(s.label).toEqual({ phase: 'mooring', countdownS: 1500 })
  })

  it('the countdown stops at zero when the estimate has passed', () => {
    const input = { ...base, status: 'mooring' as const, berthAllocatedS: 100 }
    expect(buildVesselStatus(input, 1900).countdownS).toBe(0)
    expect(buildVesselStatus(input, 2500).countdownS).toBe(0)
  })

  it('berthed with no move yet: the label stays, no countdown (starting soon)', () => {
    const input = { ...base, status: 'berthed' as const, berthAllocatedS: 100, berthedS: 1900, moves: { total: 40, done: 0 } }
    const s = buildVesselStatus(input, 2000)
    expect(s.phase).toBe('berthed')
    expect(s.countdownS).toBeNull()
    expect(s.label).toEqual({ phase: 'berthed', countdownS: null })
    // a first move still in the future does not hide it either
    expect(buildVesselStatus({ ...input, firstMoveS: 2100 }, 2000).label?.phase).toBe('berthed')
  })

  it('working: the actual berth time is the operations start, the label shows moves done of total (#427), no countdown', () => {
    const s = buildVesselStatus({ ...base, status: 'berthed', berthAllocatedS: 100, berthedS: 1900, firstMoveS: 1950, moves: { total: 40, done: 10 } }, 2000)
    expect(s.phase).toBe('working')
    expect(s.opsStartS).toBe(1900)
    expect(s.opsStartEstimated).toBe(false)
    expect(s.countdownS).toBeNull()
    expect(s.label).toEqual({ phase: 'working', countdownS: null, moves: { done: 10, total: 40 } })
    expect(s.moves).toEqual({ total: 40, done: 10, remaining: 30 })
  })

  it('unmooring keeps the moves label, departed keeps the facts and has no label', () => {
    const un = buildVesselStatus({ ...base, status: 'unmooring', berthAllocatedS: 0, berthedS: 1800, moves: { total: 4, done: 4 } }, 5000)
    expect(un.phase).toBe('unmooring')
    expect(un.label).toEqual({ phase: 'unmooring', countdownS: null, moves: { done: 4, total: 4 } })
    expect(un.moves.remaining).toBe(0)
    const gone = buildVesselStatus({ ...base, status: 'departed', berthAllocatedS: 0, berthedS: 1800, departedS: 7000 }, 8000)
    expect(gone.phase).toBe('departed')
    expect(gone.label).toBeNull()
    expect(gone.countdownS).toBeNull()
  })

  it('reports moves done and remaining per STS and never goes negative', () => {
    const s = buildVesselStatus(
      { ...base, status: 'berthed', berthedS: 10, berthAllocatedS: 0, moves: { total: 10, done: 12 }, perSts: [{ id: 'STS01', total: 6, done: 2 }, { id: 'STS02', total: 4, done: 5 }] },
      50,
    )
    expect(s.moves).toEqual({ total: 10, done: 10, remaining: 0 })
    expect(s.perSts).toEqual([{ id: 'STS01', total: 6, done: 2, remaining: 4 }, { id: 'STS02', total: 4, done: 4, remaining: 0 }])
  })

  it('an unknown ETA stays unknown', () => {
    const s = buildVesselStatus({ ...base, etaS: null }, 0)
    expect(s.etaS).toBeNull()
    expect(s.etaCountdownS).toBeNull()
  })
})

describe('vessel status from the engine and from the scene model', () => {
  const config = fixtures['two-vessels-compete-for-berth']

  it('mooring, anchorage and working agree between the query and the scene model', () => {
    const sim = createSimulation(config)
    sim.runUntil({ time: 400 })
    const model = new SceneModel(config)
    const entities = sim.query.vessels().flatMap((v) => {
      const out: { kind: 'vessel'; id: string; t: number; status: string; berthX?: number | null }[] = []
      if (v.berthAllocatedAt !== null) out.push({ kind: 'vessel', id: v.id, t: v.berthAllocatedAt, status: 'mooring', berthX: v.berthX })
      else if (v.anchored && v.arrivedAt !== null) out.push({ kind: 'vessel', id: v.id, t: v.arrivedAt, status: 'at-anchorage' })
      return out
    })
    model.apply(emptyDelta({ entities: entities as never }))
    const v1 = collectVesselStatusInput(sim.query, config, 'V001')
    const v2 = collectVesselStatusInput(sim.query, config, 'V002')
    expect(buildVesselStatus(v1, 400).phase).toBe('mooring')
    expect(buildVesselStatus(v2, 400).phase).toBe('waiting')
    expect(buildVesselStatus(v1, 400).opsStartS).toBe(config.quay.mooringS)
    const fromModel = vesselStatusInputFromModel(model, 'V001', 400)
    expect(buildVesselStatus(fromModel, 400).phase).toBe('mooring')
    expect(buildVesselStatus(fromModel, 400).opsStartS).toBe(config.quay.mooringS)
    expect(buildVesselStatus(vesselStatusInputFromModel(model, 'V002', 400), 400).phase).toBe('waiting')
    expect(buildVesselStatus(v1, 400).moves.total).toBeGreaterThan(0)
  })

  it('counts moves per STS while the vessel is worked, and reading the view leaves the log alone', () => {
    const sim = createSimulation(config)
    sim.runUntil({ time: 1500 })
    const before = sim.eventLog().length
    const s = buildVesselStatus(collectVesselStatusInput(sim.query, config, 'V001'), 1500)
    expect(s.phase).toBe('working')
    expect(s.perSts.length).toBeGreaterThan(0)
    expect(s.moves.done + s.moves.remaining).toBe(s.moves.total)
    expect(s.perSts.reduce((n, p) => n + p.total, 0)).toBe(s.moves.total)
    expect(sim.eventLog().length).toBe(before)
  })
})

describe('the working label counts moves from the scene model (#427)', async () => {
  const config = fixtures['two-vessels-compete-for-berth']
  const host = createEngineHost()
  const model = new SceneModel(config, config.seed)
  let rid = 0
  const call = async (req: WorkerRequest): Promise<unknown> => {
    const reply = await host.handle({ ...req, rid: ++rid })
    if (!reply.ok) throw new Error(reply.error)
    model.apply(reply.delta)
    return reply.result
  }
  await call({ op: 'load', config, seed: config.seed })
  // engine and display at the same time (paused): the label's count against the engine's packages
  const seen: { t: number; label: ReturnType<typeof buildVesselStatus>['label']; engineDone: number; total: number }[] = []
  for (let to = 600; to <= 24 * 3600; to += 600) {
    await call({ op: 'advance', to })
    const engine = buildVesselStatus((await call({ op: 'query', kind: 'vesselStatus', id: 'V001' })) as VesselStatusInput, to)
    seen.push({ t: to, label: buildVesselStatus(vesselStatusInputFromModel(model, 'V001', to), to).label, engineDone: engine.moves.done, total: engine.moves.total })
    if (engine.phase === 'departed') break
  }

  it('while working, done and total follow the engine (the worker reports the package counts), and the text reads phase, done / total', () => {
    const working = seen.filter((s) => s.label?.phase === 'working')
    expect(working.length).toBeGreaterThan(1)
    for (const s of working) {
      expect(s.label!.moves!.total).toBe(s.total)
      expect(s.label!.moves!.done, `at ${s.t}`).toBe(s.engineDone)
    }
    expect(working.at(-1)!.label!.moves!.done).toBeGreaterThan(working[0].label!.moves!.done)
    expect(vesselLabelText('V001', { phase: 'working', countdownS: null, moves: { done: 412, total: 1800 } })).toBe('V001 · Working · 412 / 1,800')
    // the UI locale's number format (GLOSSARY "Display settings"), not a fixed en-US
    const de = createFormatter({ locale: 'de-DE', units: 'metric' })
    expect(vesselLabelText('V001', { phase: 'working', countdownS: null, moves: { done: 412, total: 1800 } }, (n) => de.number(n, 0))).toBe('V001 · Working · 412 / 1.800')
  })

  it('hides on departure, with every planned move counted', () => {
    const last = seen.at(-1)!
    expect(last.label).toBeNull()
    const before = seen.filter((s) => s.label?.moves).at(-1)!
    expect(before.label!.moves!.done).toBe(before.total)
  })
})

describe('formatCountdown', () => {
  it('formats minutes and hours at a fixed width, rounding a part second up', () => {
    expect(formatCountdown(0)).toBe('00:00')
    expect(formatCountdown(0.2)).toBe('00:01')
    expect(formatCountdown(1500)).toBe('25:00')
    expect(formatCountdown(3725)).toBe('1:02:05')
    expect(formatCountdown(-5)).toBe('00:00')
  })
})
