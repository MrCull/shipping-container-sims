/**
 * The browser's view of KPIs (worker host protocol) is the same calculation as the CLI's:
 * same seed, same numbers (TT-07 acceptance).
 */
import { describe, expect, it, vi } from 'vitest'
import { createSimulation, exportRun, headlineKpis, highlightsOf, type KpiReport } from '../engine'
import { runCli } from '../cli/runCli'
import { fixtures } from '../scenario/fixtures'
import { createEngineHost } from '../worker/engineHost'
import type { WorkerReply, WorkerRequest } from '../worker/protocol'

const reports = vi.hoisted(() => ({ built: 0 }))
vi.mock('../engine/kpis', async (original) => {
  const real = await original<{ buildKpiReport: (...args: unknown[]) => unknown }>()
  return {
    ...real,
    buildKpiReport: (...args: unknown[]) => {
      reports.built++
      return real.buildKpiReport(...args)
    },
  }
})

const FIXTURE = 'asc-1sts-10-boxes-1block'

async function hostRun() {
  const host = createEngineHost()
  let rid = 0
  const call = async (req: WorkerRequest): Promise<Extract<WorkerReply, { ok: true }>> => {
    const reply = await host.handle({ ...req, rid: rid++ } as never)
    if (!reply.ok) throw new Error(reply.error)
    return reply
  }
  await call({ op: 'load', config: fixtures[FIXTURE], seed: fixtures[FIXTURE].seed })
  await call({ op: 'run', condition: {} })
  return call
}

describe('KPI over the worker protocol', () => {
  it('headline, highlights and series equal the engine collector the CLI uses', async () => {
    const call = await hostRun()
    const sim = createSimulation(fixtures[FIXTURE])
    sim.runUntil()
    const headline = (await call({ op: 'query', kind: 'kpiHeadline' })).result as { headline: unknown; highlights: unknown }
    expect(headline.headline).toEqual(headlineKpis(sim.kpiSeries(), sim.kpiReport()))
    expect(headline.highlights).toEqual(highlightsOf(sim.kpiSeries(), sim.kpiReport()))
    expect((await call({ op: 'query', kind: 'kpiSeries' })).result).toEqual(sim.kpiSeries())

    // and the CLI prints the same numbers
    const out: string[] = []
    runCli(['--fixture', FIXTURE], (l) => out.push(l))
    const h = headline.headline as { grossMovesPerHour: number; ascUtilisationPct: number }
    expect(out.join('\n')).toContain(`Gross moves/h:    ${h.grossMovesPerHour}`)
    expect(out.join('\n')).toContain(`ASC utilisation:  ${h.ascUtilisationPct} %`)
  })

  it('exports every kind as the engine builds it', async () => {
    const call = await hostRun()
    const sim = createSimulation(fixtures[FIXTURE])
    sim.runUntil()
    for (const kind of ['kpi-json', 'kpi-csv', 'events-json', 'events-csv'] as const)
      expect((await call({ op: 'export', kind })).result, kind).toBe(exportRun(sim, kind))
  })

  it('reports how the run ended in the engine info (for the final report)', async () => {
    const call = await hostRun()
    const info = (await call({ op: 'query', kind: 'kpiHeadline' })).info
    expect(info.status).toBe('ended')
    expect(info.endReason).toMatch(/vesselsCompleted|simDurationS|moves/)
    expect(info.endT).toBeGreaterThan(0)
  })

  it('counts moves and vessels in the engine info without building the report (it runs after every request, #602)', async () => {
    reports.built = 0
    const call = await hostRun()
    const { info } = await call({ op: 'advance', to: 1e6 })
    expect(reports.built).toBe(0)
    const full = (await call({ op: 'query', kind: 'kpis' })).result as KpiReport
    expect(reports.built).toBe(1)
    expect(full.movesCompleted).toBeGreaterThan(0)
    expect([info.movesCompleted, info.vesselsCompleted]).toEqual([full.movesCompleted, full.vesselsCompleted])
  })

  it('counts the boxes of each block as a scan of the whole yard does, also half way and after a restore', () => {
    const sim = createSimulation(fixtures[FIXTURE])
    const check = () => {
      const all = sim.query.yardSlots()
      for (const [id, block] of Object.entries(sim.kpiReport().yard!.blocks)) {
        const slots = all.filter((s) => s.blockId === id)
        expect(sim.query.yardSlots(id)).toEqual(slots)
        expect([block.boxes, block.cells, block.maxHeight]).toEqual([slots.length, slots.reduce((n, s) => n + s.span, 0), Math.max(0, ...slots.map((s) => s.tier))])
      }
      return all.length
    }
    check()
    sim.runUntil({ moves: 5 })
    const half = sim.snapshot()
    check()
    sim.runUntil()
    expect(check()).toBeGreaterThan(0)
    sim.restore(half)
    check()
  })
})
