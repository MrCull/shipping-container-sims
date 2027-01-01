/**
 * The truck forecast at the gatehouse (`modules/gateForecast.ts`): bookings still to come are counted once and never give
 * away an arrival time; without bookings the estimate follows the truck profile and agrees with what the engine then does.
 */
import { describe, expect, it } from 'vitest'
import { createSimulation } from '../engine'
import { presets } from '../terminals/presets'
import { fixtures } from '../scenario/fixtures'
import type { ScenarioConfig } from '../scenario/types'
import { buildGateBook, createGateBookReader, type GateBook } from '../modules/gateBookings'
import { FORECAST_JOBS, gateForecast, likelyRange, sortForecast } from '../modules/gateForecast'

const walkInBook = (nowS: number): GateBook => buildGateBook({ booked: false, slotS: 3600, slots: 0, capPerSlot: null, refused: 0, moved: 0, maxLateS: null, visits: [] }, nowS)

describe('with bookings', () => {
  const config = fixtures['truck-appointment-windows']
  const sim = createSimulation(config)
  sim.runUntil({})
  const data = createGateBookReader().read(sim.eventLog(), sim.query.appointmentBook())

  it('counts every booking still to come once, by slot and by job', () => {
    for (const now of [0, 1000, 4000]) {
      const book = buildGateBook(data, now)
      const f = gateForecast(book, config, 24)
      expect(f.total.trucks).toBe(book.totals.stages.due)
      expect(f.slots.reduce((n, s) => n + s.trucks, 0)).toBe(f.total.trucks)
      for (const c of [f.total, ...f.slots]) expect(FORECAST_JOBS.reduce((n, j) => n + c.jobs[j], 0)).toBe(c.trucks)
      expect(f.slots[0].fromS).toBe(now)
    }
  })

  it('shows the full slot with no places left, and stops where the bookings stop', () => {
    const f = gateForecast(buildGateBook(data, 0), config, 12)
    expect(f.slots).toHaveLength(4)
    expect(f.peak).toMatchObject({ slot: 1, trucks: 12, free: 0 })
    expect(f.capPerSlot).toBe(12)
    expect(gateForecast(buildGateBook(data, 1e6), config, 4)).toMatchObject({ slots: [], peak: null, nextHour: 0 })
  })
})

describe('without bookings', () => {
  const base = presets['TTI Algeciras baseline']()
  const config: ScenarioConfig = { ...base, kpi: { ...base.kpi, startTimeOfDayS: 6.5 * 3600 } }
  const profile = config.landside!.hourlyProfile

  it('follows the truck profile on the clock, also from half past the hour', () => {
    const f = gateForecast(walkInBook(0), config, 24)
    expect(f.slots).toHaveLength(24)
    expect(f.slots[0].trucks).toBeCloseTo((profile[6] + profile[7]) / 2, 6)
    expect(f.total.trucks).toBeCloseTo(profile.reduce((a, b) => a + b, 0), 6)
    expect(FORECAST_JOBS.reduce((n, j) => n + f.total.jobs[j], 0)).toBeCloseTo(f.total.trucks, 6)
    expect(f.nextHour).toBeCloseTo(f.slots[0].trucks, 6)
  })

  it('counts only what is left of the present hour, and nothing after the end of the run', () => {
    const whole = gateForecast(walkInBook(3600), config, 4).slots[0]
    const half = gateForecast(walkInBook(5400), config, 4).slots[0]
    expect(half.slot).toBe(whole.slot)
    expect(half.trucks).toBeLessThan(whole.trucks)
    const short = { ...config, endConditions: { simDurationS: 9000 }, kpi: { ...config.kpi, warmUpS: 0 } }
    expect(gateForecast(walkInBook(3600), short, 24).slots.map((s) => s.toS)).toEqual([7200, 9000])
  })

  it('adds the scripted trucks, which are certain', () => {
    const scripted = fixtures['truck-gate-queue']
    const f = gateForecast(walkInBook(0), scripted, 24)
    const n = scripted.landside!.scripted!.length + scripted.landside!.hourlyProfile.reduce((a, b) => a + b, 0)
    expect(f.total.trucks).toBeCloseTo(n, 6)
  })

  it('is what the engine does on average', () => {
    const quiet = fixtures['truck-gate-queue']
    const cfg: ScenarioConfig = { ...quiet, endConditions: { simDurationS: 4 * 3600 }, landside: { ...quiet.landside!, scripted: [], hourlyProfile: Array.from({ length: 24 }, (_, h) => 4 + (h % 3) * 4) } }
    const f = gateForecast(walkInBook(0), cfg, 4)
    let trucks = 0
    const RUNS = 30
    for (let seed = 1; seed <= RUNS; seed++) {
      const sim = createSimulation(cfg, undefined, { seed })
      sim.runUntil({ time: 4 * 3600 })
      trucks += sim.eventLog().filter((e) => e.type === 'TruckArrived').length
    }
    expect(Math.abs(trucks / RUNS - f.total.trucks)).toBeLessThan(4 * Math.sqrt(f.total.trucks / RUNS))
  })
})

it('gives the range a random count falls in 8 times out of 10', () => {
  expect(likelyRange(0)).toEqual({ low: 0, high: 0 })
  expect(likelyRange(10)).toEqual({ low: 6, high: 14 })
  const wide = likelyRange(900)
  expect(wide.low).toBeGreaterThan(855)
  expect(wide.high).toBeLessThan(945)
})

it('sorts by any column and keeps equal slots in time order', () => {
  const f = gateForecast(walkInBook(0), presets['TTI Algeciras baseline'](), 24)
  const down = sortForecast(f.slots, 'trucks', true)
  expect(down[0].slot).toBe(f.peak!.slot)
  for (let i = 1; i < down.length; i++) expect(down[i - 1].trucks > down[i].trucks || (down[i - 1].trucks === down[i].trucks && down[i - 1].slot < down[i].slot)).toBe(true)
  expect(sortForecast(f.slots, 'time', true)[0].slot).toBe(23)
})
