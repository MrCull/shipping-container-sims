/* eslint-disable no-restricted-imports -- the worked example needs a crane that waits from a given second: only the lashing functions can set that */
/** A limited number of lashing teams per ship (#661): who is next, and which part of a crane's wait is for a team. */
import { describe, expect, it } from 'vitest'
import { createSimulation, INVARIANTS, restoreSimulation, type EventOf, type SimSnapshot, type Simulation } from '../engine'
import { craneWaitEnds, finishLashing, lashingReport, requestLashing } from '../engine/lashing'
import type { LashingPool, SimState } from '../engine/state'
import { resetCounters } from '../engine/subsystems/warmUp'
import { makeConfigSave, parseSaveFile, planLoad } from '../persistence/saves'
import { makeVesselCall } from '../scenario/builder'
import { fixtures } from '../scenario/fixtures'
import { applyOverrides } from '../scenario/overrides'
import type { HatchConfig, ScenarioConfig } from '../scenario/types'
import { validateScenario } from '../scenario/validate'

const base = fixtures['hatch-lashing-team']
const withHatch = (hatch: HatchConfig, config: ScenarioConfig = base): ScenarioConfig => ({ ...config, hatch: { ...config.hatch, ...hatch } })
const ship = (id: string, discharge: number) => makeVesselCall(id, { name: id, sizeClass: 'feeder', discharge, maxSts: 2, sizeMix: { '40': 1 } })
/** The same berth with more boxes: covers go back on while others still have to be unlashed. */
const busy = (teams?: number): ScenarioConfig => ({ ...withHatch({ lashingTeams: teams }), seed: 4, vessels: [ship('V001', 4)] })

function run(config: ScenarioConfig, time = 20_000): Simulation {
  const sim = createSimulation(config)
  sim.runUntil({ time })
  return sim
}
function finished(config: ScenarioConfig): Simulation {
  const sim = run(config)
  expect(sim.status).toBe('ended')
  expect(sim.invariantReport().violations).toEqual([])
  return sim
}
const released = (sim: Simulation) => sim.eventLog().filter((e): e is EventOf<'HatchLashingReleased'> => e.type === 'HatchLashingReleased')
const lashing = (sim: Simulation) => sim.kpiReport().lashing!
const turnaround = (sim: Simulation) => sim.kpiReport().vessels.V001.turnaroundS

describe('covers A and B can both be unlashed from 0 s, 300 s each', () => {
  /** A state with one crane, moved by hand: only the lashing functions act on it. */
  function bench() {
    const state = createSimulation(base).snapshot().state as SimState
    const crane = state.sts.STS01
    const ask = (panelId: string, teams = 1) => requestLashing(state, teams, 'V001', { panelId, work: 'release', cycle: 0, durationS: 300 })
    const done = (panelId: string) => finishLashing(state, 'V001', panelId, 'release', 300)?.panelId ?? null
    const figures = () => {
      const { queueS, activeS, craneWaitS, craneTeamWaitS } = lashingReport(state)!.release
      return [queueS, activeS, craneWaitS, craneTeamWaitS]
    }
    const craneWaitsForB = () => {
      state.now = 240
      crane.hatchJob = { panelId: 'B', op: 'remove', packageId: 'WP1', waiting: true, padS: 0, siteId: null, startedAt: null, target: { vesselId: 'V001', bay: 0, index: 0 } }
      crane.hatchWaitSince = 240
    }
    const craneGoesOn = () => {
      craneWaitEnds(state, crane, state.now)
      crane.hatchWaitSince = null
      crane.hatchJob!.waiting = false
    }
    return { state, ask, done, figures, craneWaitsForB, craneGoesOn }
  }

  it('one team: a crane at B from 240 s waits 360 s, of which 60 s for the team', () => {
    const b = bench()
    expect([b.ask('A'), b.ask('B')]).toEqual([true, false])
    b.craneWaitsForB()
    b.state.now = 270
    expect(b.figures()).toEqual([270, 270, 30, 30])
    expect(b.figures()).toEqual([270, 270, 30, 30]) // a report leaves the state as it is
    b.state.now = 300
    expect(b.done('A')).toBe('B')
    b.state.now = 600
    expect(b.done('B')).toBeNull()
    b.craneGoesOn()
    expect(b.figures()).toEqual([300, 600, 360, 60])
    expect(lashingReport(b.state)!.sts).toEqual({ STS01: { waitS: 360, teamWaitS: 60 } })
  })

  it('measured from 250 s, only the time from then on counts', () => {
    const b = bench()
    b.state.warmUp = { durationS: 250, ended: false, vesselsCompletedBefore: 0, movesBefore: 0 }
    b.ask('A')
    b.ask('B')
    b.craneWaitsForB()
    b.state.now = 250
    b.state.warmUp.ended = true
    resetCounters(b.state)
    expect(b.figures()).toEqual([0, 0, 0, 0])
    b.state.now = 300
    b.done('A')
    b.state.now = 600
    b.done('B')
    b.craneGoesOn()
    expect(b.figures()).toEqual([50, 350, 350, 50])
  })

  it('two teams: nobody queues', () => {
    const b = bench()
    expect([b.ask('A', 2), b.ask('B', 2)]).toEqual([true, true])
    b.state.now = 300
    expect([b.done('A'), b.done('B')]).toEqual([null, null])
    expect(b.figures().slice(0, 2)).toEqual([0, 600])
  })

  it('a cover that asks as a team comes free does not jump the queue', () => {
    for (const askFirst of [true, false]) {
      const b = bench()
      b.ask('A')
      b.ask('B')
      b.state.now = 300
      if (askFirst) expect(b.ask('C')).toBe(false)
      expect(b.done('A')).toBe('B')
      if (!askFirst) expect(b.ask('C')).toBe(false)
      b.state.now = 600
      expect(b.done('B')).toBe('C')
    }
  })

  it('refuses the same task twice, and an end without a team', () => {
    const b = bench()
    b.ask('A')
    b.ask('B')
    expect(() => b.ask('A')).toThrow(/already has a release task/)
    expect(() => b.ask('B')).toThrow(/already has a release task/)
    expect(() => b.done('B')).toThrow(/No lashing team/)
  })
})

describe('a ship with two cranes, each at its own hatch cover', () => {
  const berthed = 60 // the covers have nothing on them, so both can be unlashed from here

  it('one team does one cover after the other, two do both at once', () => {
    const one = finished(base)
    const two = finished(withHatch({ lashingTeams: 2 }))
    expect(released(one).map((e) => [e.t - berthed, e.payload.delayS])).toEqual([[300, 300], [600, 300]])
    expect(released(two).map((e) => e.t - berthed)).toEqual([300, 300])
    expect(lashing(one).release).toMatchObject({ done: 2, active: 0, queued: 0, queueS: 300, activeS: 600 })
    expect(lashing(two).release).toMatchObject({ done: 2, queueS: 0, activeS: 600, craneTeamWaitS: 0 })
  })

  it('tells the wait of a crane apart from a delay of the ship', () => {
    const lost = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((seed) => {
      const [one, two] = [1, 2].map((lashingTeams) => finished({ ...withHatch({ lashingTeams }), seed }))
      expect(lashing(one).release.craneTeamWaitS).toBeGreaterThan(0)
      return turnaround(one)! - turnaround(two)!
    })
    // where the crane that waited also had the longer job the ship leaves later, else at the same time
    expect(lost.some((s) => s > 0)).toBe(true)
    expect(lost.some((s) => s === 0)).toBe(true)
  })

  it('a queue that is gone before the crane comes costs the crane nothing', () => {
    // one crane, still on the deck boxes while the other covers queue
    const { release } = lashing(finished(withHatch({ lashingTeams: 1, lashingReleaseS: 10 }, fixtures['hatch-cover-cycle'])))
    expect(release.queueS).toBeGreaterThan(0)
    expect(release.craneTeamWaitS).toBe(0)
  })

  it('with as many teams as covers the event log is that of no limit', () => {
    const free = finished(busy())
    expect(free.kpiReport().lashing).toBeUndefined()
    expect(free.snapshot().state.lashing).toBeUndefined()
    expect(finished(busy(50)).eventLogHash()).toBe(free.eventLogHash())
  })

  it('unlashing and securing share the teams, oldest first', () => {
    const sim = finished(busy(1))
    // who could start when, from the log alone: a cover is clear as the ship berths, or ready to secure once it is back
    const ready: { key: string; at: number }[] = released(sim).map((e) => ({ key: `release ${e.payload.panelId}`, at: berthed }))
    const ends: { key: string; t: number; delayS: number }[] = []
    for (const e of sim.eventLog()) {
      if (e.type === 'HatchReplaced') ready.push({ key: `secure ${e.payload.panelId}`, at: e.t })
      if (e.type === 'HatchLashingReleased' || e.type === 'HatchSecured') ends.push({ key: `${e.type === 'HatchSecured' ? 'secure' : 'release'} ${e.payload.panelId}`, t: e.t, delayS: e.payload.delayS })
    }
    expect(ends.map((x) => x.key)).toEqual(ready.map((x) => x.key))
    let free = 0
    let queueS = 0
    ends.forEach((x, i) => {
      const start = Math.max(free, ready[i].at)
      expect(x.t).toBeCloseTo(start + x.delayS, 6)
      queueS += start - ready[i].at
      free = x.t
    })
    const { release, secure } = lashing(sim)
    expect(release.queueS + secure.queueS).toBeCloseTo(queueS, 2)
    expect(secure.queueS).toBeGreaterThan(0)
    expect(secure.craneTeamWaitS).toBeGreaterThan(0)
    expect(release.craneWaitS + secure.craneWaitS).toBeCloseTo(sim.kpiReport().hatch!.waitS, 2)
    expect(Object.values(sim.snapshot().state.lashing!)).toEqual([{ active: [], queue: [] }])
  })

  it('each ship has its own teams', () => {
    const sim = finished({ ...base, quay: { ...base.quay, lengthM: 400 }, sts: [60, 150, 240, 330].map((gantryX, i) => ({ ...base.sts[0], id: `STS0${i + 1}`, gantryX })), vessels: [ship('V001', 2), ship('V002', 2)], endConditions: { vesselsCompleted: 2 } })
    const first = released(sim).filter((e) => e.t === berthed + 300)
    expect(first.map((e) => e.payload.vesselId).sort()).toEqual(['V001', 'V002'])
  })

  it('work that takes no time needs no team', () => {
    for (const config of [withHatch({ lashingReleaseS: 0, lashingSecureS: 0 }), { ...base, subsystems: { quay: 'instant' as const } }]) {
      const { release, secure } = lashing(finished(config))
      for (const w of [release, secure]) expect(w).toMatchObject({ done: 2, queueS: 0, activeS: 0, craneTeamWaitS: 0 })
    }
  })

  it('a ship with deck boxes only never asks for a team', () => {
    const deck = fixtures['hatch-deck-only-no-open']
    const sim = run(withHatch({ lashingTeams: 1 }, deck))
    expect(sim.kpiReport().lashing).toBeUndefined()
    expect(sim.eventLogHash()).toBe(run(deck).eventLogHash())
  })

  it('restored with a cover in the queue and a crane waiting, the run ends as it would have', () => {
    const half = run(base, 400)
    expect(lashing(half).release).toMatchObject({ done: 1, active: 1, queued: 0 })
    const early = run(base, 300)
    const open = lashing(early).release
    expect(open).toMatchObject({ done: 0, active: 1, queued: 1, queueS: 240, activeS: 240 })
    expect(open.craneTeamWaitS).toBeGreaterThan(0)
    const whole = finished(base)
    for (const sim of [early, half]) {
      const resumed = restoreSimulation(JSON.parse(JSON.stringify(sim.snapshot())) as SimSnapshot)
      expect(lashing(resumed)).toEqual(lashing(sim))
      resumed.runUntil()
      expect(resumed.eventLogHash()).toBe(whole.eventLogHash())
      expect(resumed.kpiReport()).toEqual(whole.kpiReport())
    }
  })
})

describe('the setting', () => {
  it.each([0, -1, 1.5, NaN, '2', null])('refuses %s teams', (n) => {
    const config = withHatch({ lashingTeams: n as number })
    expect(validateScenario(config).errors.map((e) => e.key)).toContain('setup.check.lashingTeams')
    expect(() => createSimulation(config)).toThrow()
  })

  it('goes through a save, and the dialog can set and clear it', () => {
    const loaded = planLoad(parseSaveFile(JSON.stringify(makeConfigSave('teams', base, 2))))
    expect(loaded).toMatchObject({ config: { hatch: { lashingTeams: 1 } } })
    expect(applyOverrides(base, { lashingTeams: 3 }).hatch).toEqual({ lashingTeams: 3 })
    expect(applyOverrides(base, { lashingTeams: null }).hatch).toEqual({})
    expect(applyOverrides(base, {}).hatch).toEqual({ lashingTeams: 1 })
  })
})

describe('invariant hatch.lashing-teams', () => {
  const broken: [string, (pool: LashingPool, state: SimState) => void, RegExp][] = [
    ['two teams where there is one', (p) => p.active.push(p.queue.pop()!), /over the limit of 1/],
    ['a free team with a cover waiting', (p) => p.active.pop(), /waiting with 0 of 1/],
    ['a team that never leaves', (p) => void (p.active[0].startedAt = -500), /which was over/],
    ['a cover with two tasks', (p) => p.queue.push(structuredClone(p.active[0])), /two lashing tasks/],
    ['a newer cover before an older one', (p) => p.queue.unshift({ ...p.queue[0], panelId: 'V001:H00-0', eligibleAt: 200 }), /not oldest first/],
    ['a ship that leaves with a team aboard', (_p, state) => void (state.vessels.V001.status = 'unmooring'), /unmooring with lashing work left/],
  ]
  const check = (state: SimState) => INVARIANTS.find((i) => i.id === 'hatch.lashing-teams')!.check(state, base)
  it.each(broken)('%s', (_name, tamper, message) => {
    const { state } = run(base, 300).snapshot()
    expect(check(state)).toEqual([])
    tamper(state.lashing!.V001, state as SimState)
    expect(check(state).join()).toMatch(message)
  })
})
