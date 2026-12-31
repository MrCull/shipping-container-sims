/**
 * #563: cranes that work around their neighbours (`quay.workAroundNeighbours`, both TTI presets). On the peak day STS102 starts
 * its first ship behind STS101, which stands too near bay 3: it begins with bay 4 instead of waiting.
 */
import { describe, expect, it } from 'vitest'
import { createSimulation, neighbourBaysNear, type Simulation } from '../engine'
import { PEAK_DAY_PRESET_NAME, presets, SMALL_PRESET_NAME, TTI_PRESET_NAME } from '../terminals/presets'
import type { ScenarioConfig } from '../scenario/types'

const START_S = 2400

const runs = new Map<boolean, Simulation>()

/** The peak day at `START_S`. Slow (the whole yard is filled first), so each setting runs once: tests only read it. */
function peakDay(workAroundNeighbours: boolean): Simulation {
  const done = runs.get(workAroundNeighbours)
  if (done) return done
  const config: ScenarioConfig = presets[PEAK_DAY_PRESET_NAME]()
  const sim = createSimulation({ ...config, quay: { ...config.quay, workAroundNeighbours } })
  sim.runUntil({ time: START_S })
  runs.set(workAroundNeighbours, sim)
  return sim
}

const firstBay = (sim: Simulation, stsId: string): number => {
  const started = sim.eventLog().find((e) => e.type === 'WorkPackageStarted' && e.payload.stsId === stsId)
  if (started?.type !== 'WorkPackageStarted') throw new Error(`${stsId} started no package`)
  return sim.query.workPackages(stsId).find((p) => p.id === started.payload.packageId)!.bay
}

describe('cranes that work around their neighbours', () => {
  it('is on in the TTI presets only', () => {
    expect([PEAK_DAY_PRESET_NAME, TTI_PRESET_NAME, SMALL_PRESET_NAME].map((n) => presets[n]().quay.workAroundNeighbours ?? false)).toEqual([true, true, false])
  })

  it('starts with bay 3 when it may not', () => {
    expect(firstBay(peakDay(false), 'STS102')).toBe(3)
  })

  it('starts with bay 4 while STS101 holds bay 3 up, and goes back to bay 3 after it', () => {
    const sim = peakDay(true)
    expect(firstBay(sim, 'STS102')).toBe(4)
    const next = sim.query.workPackages('STS102').filter((p) => p.status !== 'complete' && p.status !== 'active').sort((a, b) => a.seq - b.seq)
    expect(next[0]).toMatchObject({ bay: 3, kind: 'discharge' })
    expect(sim.query.workPackages('STS102').map((p) => p.seq).sort((a, b) => a - b)).toEqual(sim.query.workPackages('STS102').map((_, i) => i))
    expect(sim.firstError).toBeNull()
  })

  it('counts the bays a neighbour would be kept out of', () => {
    const sim = peakDay(true)
    const ctx = { state: sim.snapshot().state, config: sim.config }
    // the hatch of bay 4 lies at 83 m; STS101 still has bays 0 to 2 (27, 41 and 55 m) and the cranes keep 27 m apart
    expect(neighbourBaysNear(ctx, ctx.state.sts.STS102, 83, 83)).toBe(0)
    expect(neighbourBaysNear(ctx, ctx.state.sts.STS102, 83, 75)).toBe(1)
    expect(neighbourBaysNear(ctx, ctx.state.sts.STS102, 83, 50)).toBe(3)
  })
})
