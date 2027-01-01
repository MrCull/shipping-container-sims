/** Drivers who come early, late or not at all (#658): the bookings stay as made, and the driver's part is told apart from the queue's. */
import { describe, expect, it } from 'vitest'
import { ATTENDANCES, attendanceOf, attendancePlan, countAttendance, createSimulation, planAppointments, restoreSimulation, type Appointment, type EngineEvent, type EventOf, type Simulation } from '../engine'
import { bookedWithin, buildGateBook, createGateBookReader, filterRows, ALL_TRUCKS } from '../modules/gateBookings'
import { gateForecast } from '../modules/gateForecast'
import { makeConfigSave, parseSaveFile, planLoad } from '../persistence/saves'
import { fixtures } from '../scenario/fixtures'
import type { AppointmentConfig, ScenarioConfig } from '../scenario/types'
import { validateScenario } from '../scenario/validate'

const base = fixtures['truck-appointment-windows']
const withDrivers = (a: AppointmentConfig, config: ScenarioConfig = base): ScenarioConfig => ({ ...config, landside: { ...config.landside!, appointments: { ...config.landside!.appointments, ...a } } })
const run = (config: ScenarioConfig, time?: number): Simulation => {
  const sim = createSimulation(config)
  sim.runUntil(time === undefined ? undefined : { time })
  return sim
}
const arrivals = (sim: Simulation) => sim.eventLog().filter((e): e is EventOf<'TruckArrived'> => e.type === 'TruckArrived')
const bookingsOf = (sim: Simulation) => sim.query.appointments().map(({ id, windowIndex, arriveAtS, transaction }) => ({ id, windowIndex, arriveAtS, transaction }))
const attendance = (sim: Simulation) => sim.kpiReport().landside!.appointments!.attendance!
const bookAt = (sim: Simulation, asOfS: number) => buildGateBook(createGateBookReader().read(sim.eventLog(), sim.query.appointmentBook()), asOfS)

describe('the slot 1800 s to 3600 s', () => {
  const seen = (arrivedAtS: number | null, gateStartedAtS: number | null = null) => ({ windowIndex: 1, arrivedAtS, gateStartedAtS })
  const count = (b: ReturnType<typeof seen>, nowS: number) => Object.entries(countAttendance([b], 1800, 120, nowS)).filter(([, n]) => n > 0).map(([k]) => k)

  it.each([
    [1790, 1810, ['early']],
    [1799.999, 1810, ['early']],
    [1800, 1810, ['onTime']],
    [3599, 3601, ['onTime', 'queueMissed']],
    [3599, 3600, ['onTime', 'queueMissed']],
    [3600, 3601, ['late']],
    [3601, 3602, ['late']],
  ])('a truck that turns up at %d s and gets its turn at %d s', (arrived, started, expected) => {
    expect(count(seen(arrived, started), 5000)).toEqual(expected)
  })

  it('shows a wait past the end of the slot as open until the turn comes', () => {
    expect(count(seen(3000), 3599)).toEqual(['onTime'])
    expect(count(seen(3000), 3600)).toEqual(['onTime', 'queueOverrun'])
    expect(count(seen(3601), 3700)).toEqual(['late'])
  })

  it('calls a truck that is not there a no-show only once it can no longer come', () => {
    expect([3599, 3719.999, 3720].map((nowS) => attendanceOf(seen(null), 1800, 120, nowS))).toEqual(['pending', 'pending', 'noShow'])
  })
})

describe('attendancePlan', () => {
  const draws = () => {
    let n = 0
    return () => (n++ * 0.6180339887) % 1
  }
  const plan = planAppointments(base, draws()).appointments
  const at = (a: AppointmentConfig, list: Appointment[] = plan) => attendancePlan(withDrivers(a), list, draws()).map((x) => x.arriveAtS)

  it('gives whole seconds from so early to so late, never before the start', () => {
    const times = at({ maxEarlyS: 600, maxLateS: 900 })
    const offsets = times.map((t, i) => t! - plan[i].arriveAtS)
    plan.forEach((a, i) => {
      if (a.arriveAtS < 600) return
      expect(offsets[i]).toBeCloseTo(Math.round(offsets[i]), 3)
      expect(offsets[i]).toBeGreaterThanOrEqual(-600)
      expect(offsets[i]).toBeLessThanOrEqual(900)
    })
    expect(Math.min(...offsets)).toBeLessThan(-300)
    expect(Math.max(...offsets)).toBeGreaterThan(600)
    expect(at({ maxEarlyS: 100_000 }, [{ ...plan[0], arriveAtS: 5 }])).toEqual([0])
  })

  it('moves nobody else when more stay away', () => {
    const all = at({ maxEarlyS: 600, maxLateS: 900 })
    const some = at({ maxEarlyS: 600, maxLateS: 900, noShowProbability: 0.4 })
    expect(some).toContain(null)
    some.forEach((t, i) => t !== null && expect(t).toBe(all[i]))
    expect(at({ noShowProbability: 1 }).every((t) => t === null)).toBe(true)
  })

  it('has the truck there before the gate gives up on it, even when its planned time was rounded up to the end of the slot', () => {
    const edge = [{ ...plan[0], windowIndex: 0, arriveAtS: 1800 }]
    const [t] = attendancePlan(withDrivers({ maxLateS: 10 }), edge, () => 0.999)
    expect(t.arriveAtS).toBeLessThan(1810)
  })
})

describe('a run with drivers who stray', () => {
  const plain = run(base)
  const config = fixtures['truck-attendance']
  const sim = run(config)

  it('changes nothing while all three are 0', () => {
    expect(run(withDrivers({ maxEarlyS: 0, maxLateS: 0, noShowProbability: 0 })).eventLogHash()).toBe(plain.eventLogHash())
    expect(plain.kpiReport().landside!.appointments!.attendance).toBeUndefined()
    expect(bookAt(plain, 4000).attendance).toBeNull()
  })

  it.each([[{ noShowProbability: 1 }], [{ maxEarlyS: 1200 }], [{ maxLateS: 1800, noShowProbability: 0.3 }]])('keeps the same bookings with %j', (drivers) => {
    expect(bookingsOf(run(withDrivers(drivers), 1))).toEqual(bookingsOf(plain))
  })

  it('sends nobody when all stay away, and counts them only as their time runs out', () => {
    const none = run(withDrivers({ noShowProbability: 1, maxLateS: 120 }), 1919)
    const first = none.query.appointments().filter((a) => a.windowIndex === 0).length
    const booked = none.query.appointments().length
    expect(first).toBeGreaterThan(0)
    expect(attendance(none)).toMatchObject({ noShow: 0, pending: booked })
    none.runUntil({ time: 1920 })
    expect(attendance(none)).toMatchObject({ noShow: first, pending: booked - first })
    none.runUntil()
    expect(arrivals(none)).toHaveLength(0)
    // the run ends before the gate gives up on the last slot
    expect(attendance(none).pending).toBeGreaterThan(0)
    expect(none.kpiReport().landside!.trucksIn).toBe(0)
  })

  it('has every kind, and the report and the gate book agree on all of them at every time', () => {
    expect(sim.invariantReport().violations).toEqual([])
    const booked = sim.query.appointments().length
    const live = createSimulation(config)
    const kinds = new Set<string>()
    for (let nowS = 300; nowS <= 7200; nowS += 300) {
      live.runUntil({ time: nowS })
      const n = attendance(live)
      expect(ATTENDANCES.reduce((sum, a) => sum + n[a], 0)).toBe(booked)
      // the book is read from the whole run, cut at this time: as after a rewind
      const book = bookAt(sim, nowS)
      expect(book.attendance).toEqual(n)
      expect(book.totals.stages.absent).toBe(n.noShow)
      for (const a of [...ATTENDANCES, 'queueMissed', 'queueOverrun'] as const) if (n[a] > 0) kinds.add(a)
    }
    expect([...kinds].sort()).toEqual([...ATTENDANCES, 'queueMissed', 'queueOverrun'].sort())
  })

  it('goes by the slot that was booked, not by the one the truck came in, for what the gate counts as delayed', () => {
    const windowOf = new Map(sim.query.appointments().map((a) => [a.id, a.windowIndex]))
    const came = new Map(arrivals(sim).map((e) => [e.payload.truckId, e]))
    for (const e of came.values()) expect(e.payload.windowIndex).toBe(windowOf.get(e.payload.appointmentId!))
    const started = sim.eventLog().filter((e): e is EventOf<'TruckGateStarted'> => e.type === 'TruckGateStarted')
    const after = started.filter((e) => e.t >= (came.get(e.payload.truckId)!.payload.windowIndex! + 1) * 1800)
    expect(sim.kpiReport().landside!.appointments!.delayed).toBe(after.length)
    // some came early: by the slot they came in they would count as delayed, by their own they do not
    const naive = started.filter((e) => e.t >= (Math.floor(came.get(e.payload.truckId)!.t / 1800) + 1) * 1800)
    expect(after.map((e) => e.payload.truckId)).not.toEqual(naive.map((e) => e.payload.truckId))
    expect(sim.kpiSeries().series['landside.appointments-delayed'].entities.terminal.total).toBe(after.length)
  })

  it('tells nothing of who stays away before it shows', () => {
    const before = bookAt(sim, 3000)
    const later = bookAt(sim, 7200)
    const absent = new Set(later.rows.filter((r) => r.stage === 'absent').map((r) => r.key))
    expect(absent.size).toBeGreaterThan(0)
    for (const r of before.rows) if (absent.has(r.key)) expect(r).toMatchObject({ stage: 'due', attendance: 'pending', late: false, arrivedS: null, waitS: null, totalS: null })
    // all bookings of the slots ahead are expected, the absent ones too
    const ahead = gateForecast(before, config, 4).slots.filter((s) => s.slot >= 2)
    for (const s of ahead) expect(s.trucks).toBe(before.rows.filter((r) => r.slot === s.slot && r.stage === 'due').length)
    // a truck whose slot is over and that may still come is expected in the present one, as long as the gate waits for it
    const at = bookAt(sim, 3600)
    const overdue = at.rows.filter((r) => r.stage === 'due' && r.slot < at.nowSlot).length
    expect(overdue).toBeGreaterThan(0)
    expect(gateForecast(at, config, 4).slots[0].trucks).toBe(overdue + at.rows.filter((r) => r.stage === 'due' && r.slot === at.nowSlot).length)
    expect(gateForecast(at, config, 4).total.trucks).toBe(at.totals.stages.due)
    expect(bookedWithin(at, 7200)).toBe(at.rows.filter((r) => r.stage === 'due' && r.slot < at.nowSlot + 4).length)
    // an absence that has run out is expected no more, and has neither a visit nor a wait
    for (const r of later.rows.filter((x) => x.stage === 'absent')) expect(r).toMatchObject({ truckId: null, late: false, phases: null, waitS: null, totalS: null })
    expect(JSON.stringify(sim.query.appointments().filter((a) => a.arrivedAtS === undefined))).not.toMatch(/absent|noShow/)
  })

  it('finds the trucks that came early and late', () => {
    const book = bookAt(sim, 7200)
    expect(filterRows(book.rows, { ...ALL_TRUCKS, stage: 'cameEarly' })).toHaveLength(book.attendance!.early)
    expect(filterRows(book.rows, { ...ALL_TRUCKS, stage: 'cameLate' })).toHaveLength(book.attendance!.late)
    expect(filterRows(book.rows, { ...ALL_TRUCKS, stage: 'absent' })).toHaveLength(book.attendance!.noShow)
  })

  it('carries on the same after a restore', () => {
    const half = run(config, 3000)
    const back = restoreSimulation(JSON.parse(JSON.stringify(half.snapshot())))
    back.runUntil()
    expect(back.eventLogHash()).toBe(sim.eventLogHash())
    expect(attendance(back)).toEqual(attendance(sim))
  })
})

it('holds a booking that was moved to another slot to that slot', () => {
  const moved = run(withDrivers({ moveWithinS: 3600, maxPerWindow: 9, maxEarlyS: 1200, maxLateS: 1200 }))
  const list = moved.query.appointments().filter((a) => a.askedWindow !== undefined && a.arrivedAtS !== undefined)
  expect(list.length).toBeGreaterThan(0)
  const rows = new Map(bookAt(moved, moved.query.now()).rows.map((r) => [r.key, r]))
  const report = moved.kpiReport().landside!.appointments!
  expect(report.attendance).toEqual(bookAt(moved, moved.query.now()).attendance)
  expect(report.delayed).toBe(moved.query.appointments().filter((a) => a.gateStartedAtS !== undefined && a.gateStartedAtS >= (a.windowIndex + 1) * 1800).length)
  for (const a of list) expect(rows.get(a.id)!.attendance).toBe(a.arrivedAtS! < a.windowIndex * 1800 ? 'early' : a.arrivedAtS! < (a.windowIndex + 1) * 1800 ? 'onTime' : 'late')
})

it('reads a late and a queued truck from the events alone', () => {
  const log = [
    { type: 'TruckArrived', t: 1790, payload: { truckId: 'T1', transaction: 'dropEmpty', legs: [], queueLength: 1, appointmentId: 'A1', windowIndex: 1 } },
    { type: 'TruckGateStarted', t: 1810, payload: { truckId: 'T1' } },
    { type: 'TruckArrived', t: 3599, payload: { truckId: 'T2', transaction: 'dropEmpty', legs: [], queueLength: 1, appointmentId: 'A2', windowIndex: 1 } },
    { type: 'TruckGateStarted', t: 3601, payload: { truckId: 'T2' } },
    { type: 'TruckArrived', t: 3601, payload: { truckId: 'T3', transaction: 'dropEmpty', legs: [], queueLength: 1, appointmentId: 'A3', windowIndex: 1 } },
    { type: 'TruckGateStarted', t: 3602, payload: { truckId: 'T3' } },
  ] as unknown as EngineEvent[]
  // A4 never comes; A2 was moved here from the slot before
  const list = ['A1', 'A2', 'A3', 'A4'].map((id, i) => ({ id, windowIndex: 1, arriveAtS: 2000, transaction: 'dropEmpty' as const, ...(i === 1 ? { askedWindow: 0 } : {}) }))
  const data = createGateBookReader().read(log, { windowS: 1800, capPerWindow: 4, windows: 2, rejected: 0, maxLateS: 120, list })
  const at = (nowS: number) => buildGateBook(data, nowS).attendance
  expect(at(3720)).toEqual({ early: 1, onTime: 1, late: 1, noShow: 1, pending: 0, queueMissed: 1, queueOverrun: 0 })
  expect(at(3600)).toEqual({ early: 1, onTime: 1, late: 0, noShow: 0, pending: 2, queueMissed: 0, queueOverrun: 1 })
  expect(buildGateBook(data, 3720).rows.filter((r) => r.late).map((r) => r.key)).toEqual(['A2', 'A3'])
})

it('refuses settings that make no sense, and starts where trucks bring the ships their boxes', () => {
  const errors = (c: ScenarioConfig) => validateScenario(c).errors.map((e) => e.key)
  for (const bad of [{ maxEarlyS: -1 }, { maxLateS: 1.5 }, { noShowProbability: 1.1 }, { noShowProbability: NaN }, { maxLateS: '60' as never }]) {
    expect(errors(withDrivers(bad))).toContain('setup.check.attendance')
    expect(() => createSimulation(withDrivers(bad))).toThrow()
  }
  const empty: ScenarioConfig = { ...base, yardStart: { mode: 'empty' } }
  expect(errors(empty)).not.toContain('setup.check.attendanceStart')
  expect(errors(withDrivers({ maxLateS: 60 }, empty))).toContain('setup.check.attendanceStart')
})

it('keeps the three settings in a saved scenario', () => {
  const loaded = planLoad(parseSaveFile(JSON.stringify(makeConfigSave('drivers', fixtures['truck-attendance'], 12))))
  expect('config' in loaded && loaded.config.landside!.appointments).toMatchObject({ maxEarlyS: 1200, maxLateS: 1800, noShowProbability: 0.1 })
})
