/** Two cards of the final report: empty driving of the shuttle carriers (#647), truck bookings beside truck visits (#646). */
import { describe, expect, it } from 'vitest'
import { createSimulation, headlineKpis, type KpiSeriesReport } from '../engine'
import type { ScenarioConfig } from '../scenario/types'
import { shuttleTravel } from '../modules/shuttleTravel'
import { truckFigures } from '../modules/truckFigures'
import { fixtures } from '../scenario/fixtures'
import { presets } from '../terminals/presets'

function ended(config: ScenarioConfig) {
  const sim = createSimulation(config)
  sim.runUntil()
  const series = sim.kpiSeries()
  return { sim, series, report: sim.kpiReport(), headline: headlineKpis(series, sim.kpiReport()) }
}

describe('shuttleTravel', () => {
  const jobs = (totals: (number | null)[]) => ({ series: { 'shc.jobs': { entities: Object.fromEntries(totals.map((total, i) => [`SHC0${i}`, { total }])) } } }) as unknown as KpiSeriesReport

  it('divides the metres of the fleet by its trips, not one carrier at a time', () => {
    // 100 m over one trip and 500 m over three
    expect(shuttleTravel(jobs([1, 3]), { shcEmptyDistanceM: 600, shcEmptyTravelRatio: 0.5 })).toEqual({ emptyM: 600, trips: 4, perTripM: 150, meanEmptyShare: 0.5 })
  })

  it('has no figure per trip before the first is done, and nothing at all without carriers', () => {
    expect(shuttleTravel(jobs([0, null]), { shcEmptyDistanceM: 80, shcEmptyTravelRatio: 1 })).toMatchObject({ trips: 0, perTripM: null })
    const { series, headline } = ended(fixtures['tracer-1sts-10-boxes'])
    expect(shuttleTravel(series, headline)).toBeNull()
  })

  it('counts a twin carry as one trip', () => {
    const twin = Object.values(fixtures).find((c) => c.shcs?.some((s) => s.twinCarry))!
    const { sim, series, headline } = ended(twin)
    const cleared = sim.eventLog().filter((e) => e.type === 'ShcCleared')
    expect(cleared.some((e) => e.type === 'ShcCleared' && e.payload.twin)).toBe(true)
    expect(shuttleTravel(series, headline)!.trips).toBe(cleared.length)
  })
})

describe('truckFigures', () => {
  it('keeps bookings and completed visits apart, in a run stopped before every truck came', () => {
    const base = fixtures['truck-appointment-windows']
    const { sim, report } = ended({ ...base, endConditions: { simDurationS: 2400 } })
    const { bookings, visits } = truckFigures(report.landside!)
    expect(bookings!.refused).toBeGreaterThan(0)
    expect(visits.completed).toBe(sim.eventLog().filter((e) => e.type === 'TruckGateOut').length)
    expect(visits.completed).toBeLessThan(bookings!.made)
  })

  it('a booking both moved and changed is still one booking, in the booking the engine makes', () => {
    const peak = presets['TTI Algeciras, peak day']({ movesScale: 0.1 })
    // no import is ready at the start, so many jobs are changed; the busy hours move many bookings
    const sim = createSimulation({ ...peak, yardStart: { ...peak.yardStart!, importsReadyPct: 0 } })
    sim.runUntil({ time: 1 }) // the bookings are made as the run starts
    const list = sim.query.appointmentBook()!.list
    const both = list.filter((a) => a.askedWindow !== undefined && a.askedFor !== undefined).length
    expect(both).toBeGreaterThan(0)
    const { made, moved, changed } = truckFigures(sim.kpiReport().landside!).bookings!
    expect(made).toBe(list.length)
    expect(moved + changed).toBe(list.filter((a) => a.askedWindow !== undefined || a.askedFor !== undefined).length + both)
  })

  it('takes the counters as they are', () => {
    const appointments = { windowS: 1800, capPerWindow: 1, windows: 2, booked: 1, rejected: 0, moved: 1, swapped: 1, maxBookedPerWindow: 1, delayed: 0 }
    expect(truckFigures({ appointments, trucksOut: 0, fallbacks: 0 })).toEqual({ bookings: { made: 1, refused: 0, moved: 1, changed: 1, attendance: null }, visits: { completed: 0, fellBack: 0 } })
  })

  it('has visits and no bookings where trucks come unannounced', () => {
    const { report } = ended(fixtures['truck-gate-queue'])
    expect(truckFigures(report.landside!)).toEqual({ bookings: null, visits: { completed: report.landside!.trucksOut, fellBack: report.landside!.fallbacks } })
    expect(report.landside!.trucksOut).toBeGreaterThan(0)
  })
})
