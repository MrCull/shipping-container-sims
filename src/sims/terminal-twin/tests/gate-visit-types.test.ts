/**
 * Trucks per hour by visit type (`modules/gateVisitTypes.ts`): every truck once, in the hour it came or is booked for, and
 * the same trucks in both splits; without bookings the hours ahead are the forecast's estimate.
 */
import { describe, expect, it } from 'vitest'
import { createSimulation } from '../engine'
import { fixtures } from '../scenario/fixtures'
import { buildGateBook, createGateBookReader } from '../modules/gateBookings'
import { gateForecast } from '../modules/gateForecast'
import { gateVisits, partOf, sortVisits, trucksOf, VISIT_PARTS } from '../modules/gateVisitTypes'

function run(name: string) {
  const config = fixtures[name]
  const sim = createSimulation(config)
  sim.runUntil({})
  return { config, sim, data: createGateBookReader().read(sim.eventLog(), sim.query.appointmentBook()) }
}

describe('with bookings', () => {
  const { config, data } = run('truck-appointment-windows')

  it('counts every truck once, came and still to come, whichever way it is split', () => {
    for (const now of [0, 1000, 4000, 7000]) {
      const book = buildGateBook(data, now)
      const v = gateVisits(book, config, 'around')
      expect(v.total.due).toBe(book.totals.stages.due)
      expect(trucksOf(v.total)).toBe(book.totals.total)
      for (const h of [v.total, ...v.hours]) for (const parts of Object.values(VISIT_PARTS)) expect(parts.reduce((n, p) => n + partOf(h, p), 0)).toBe(trucksOf(h))
    }
  })

  it('has trucks that came only up to now and trucks to come only from now', () => {
    const v = gateVisits(buildGateBook(data, 4000), config, 'around')
    expect(v.nowHour).toBe(1)
    for (const h of v.hours) {
      if (h.hour < v.nowHour) expect(h.due).toBe(0)
      if (h.hour > v.nowHour) expect(h.came).toBe(0)
    }
  })

  it('shows one side of now when asked, and sorts by any part', () => {
    const book = buildGateBook(data, 4000)
    expect(gateVisits(book, config, 'past').total.due).toBe(0)
    expect(gateVisits(book, config, 'next').hours[0].hour).toBe(1)
    const { hours } = gateVisits(book, config, 'around')
    const sorted = sortVisits(hours, 'collect', true).map((h) => partOf(h, 'collect'))
    expect(sorted).toEqual([...sorted].sort((a, b) => b - a))
  })
})

it('without bookings adds the estimate to the trucks that came', () => {
  const { config, sim, data } = run('truck-gate-queue')
  const now = 1000
  const book = buildGateBook(data, now)
  const v = gateVisits(book, config, 'around')
  expect(v.total.came).toBe(sim.eventLog().filter((e) => e.type === 'TruckArrived' && e.t <= now).length)
  expect(v.total.due).toBeCloseTo(gateForecast(book, config, 12).total.trucks, 6)
})
