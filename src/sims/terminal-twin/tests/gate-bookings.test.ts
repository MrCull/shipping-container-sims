/**
 * Truck bookings at the gatehouse (`modules/gateBookings.ts`): the visits read from the event log agree with the engine's
 * own KPIs, nothing later than the display time shows, and grouping and filtering count every truck once.
 */
import { describe, expect, it } from 'vitest'
import { createSimulation, type EngineEvent } from '../engine'
import { fixtures } from '../scenario/fixtures'
import { buildGateBook, createGateBookReader, filterRows, GATE_GROUPS, groupRows, type GateBookData, type GateFilter } from '../modules/gateBookings'

function run(name: string) {
  const sim = createSimulation(fixtures[name])
  sim.runUntil({})
  return { sim, data: createGateBookReader().read(sim.eventLog(), sim.query.appointmentBook()) }
}
const booked = run('truck-appointment-windows')
const ALL: GateFilter = { stage: 'all', group: null, text: '' }

describe('a scenario with bookings', () => {
  it('agrees with the engine KPIs at the end of the run', () => {
    const { sim, data } = booked
    const kpi = sim.kpiReport().landside!
    const book = buildGateBook(data, sim.now)
    expect(book.booked).toBe(true)
    expect(book.totals.total).toBe(kpi.appointments!.booked)
    expect(book.refused).toBe(kpi.appointments!.rejected)
    expect(book.refused).toBeGreaterThan(0)
    expect(book.capPerSlot).toBe(kpi.appointments!.capPerWindow)
    const log = sim.eventLog()
    expect(book.totals.stages.gone).toBe(log.filter((e) => e.type === 'TruckGateOut').length)
    expect(book.totals.stages.inside).toBe(sim.query.trucks().filter((t) => t.gateInAt !== null).length - log.filter((e) => e.type === 'TruckGateOut').length + log.filter((e) => e.type === 'TruckDeparted').length)
    const stillWaitingLate = book.rows.filter((r) => r.late && r.stage === 'gate').length
    expect(book.rows.filter((r) => r.late).length - stillWaitingLate).toBeLessThanOrEqual(kpi.appointments!.delayed)
    expect(book.totals.late).toBeGreaterThanOrEqual(kpi.appointments!.delayed)
  })

  it('shows every booking as still to come at the start, with nothing the gatehouse can not know yet', () => {
    const book = buildGateBook(booked.data, 0)
    expect(book.totals.stages).toEqual({ due: book.totals.total, gate: 0, inside: 0, gone: 0 })
    for (const r of book.rows) expect([r.truckId, r.arrivedS, r.blockId, r.vesselId, r.turnS, r.boxes.length, r.late]).toEqual([null, null, null, null, null, 0, false])
  })

  it('moves trucks through the stages with the display time, never backwards', () => {
    const order = ['due', 'gate', 'inside', 'gone']
    let before = new Map<string, number>()
    for (let t = 0; t <= booked.sim.now; t += 300) {
      const now = new Map(buildGateBook(booked.data, t).rows.map((r) => [r.key, order.indexOf(r.stage)]))
      for (const [key, stage] of before) expect(now.get(key)).toBeGreaterThanOrEqual(stage)
      before = now
    }
  })

  it('counts every truck once in every grouping and in the slots', () => {
    const book = buildGateBook(booked.data, 4000)
    for (const by of GATE_GROUPS) {
      const groups = groupRows(book.rows, by)
      expect(groups.reduce((n, g) => n + g.total, 0)).toBe(book.totals.total)
      for (const g of groups) expect(filterRows(book.rows, { ...ALL, group: { by, key: g.key } })).toHaveLength(g.total)
    }
    expect(book.slots.reduce((n, s) => n + s.total, 0)).toBe(book.totals.total)
    expect(Math.max(...book.slots.map((s) => s.total))).toBeLessThanOrEqual(book.capPerSlot!)
  })

  it('filters by stage and finds a truck by any of its ids', () => {
    const book = buildGateBook(booked.data, booked.sim.now)
    const row = book.rows.find((r) => r.boxes.length > 0 && r.blockId)!
    for (const id of [row.bookingId!, row.truckId!, row.boxes[0].containerId, row.blockId!]) expect(filterRows(book.rows, { ...ALL, text: id.toLowerCase() })).toContain(row)
    expect(filterRows(book.rows, { ...ALL, stage: 'gone' })).toHaveLength(book.totals.stages.gone)
    expect(filterRows(book.rows, { ...ALL, text: 'no such truck' })).toHaveLength(0)
  })
})

it('reading in steps gives the same visits as reading once', () => {
  const log = booked.sim.eventLog()
  const reader = createGateBookReader()
  const plan = booked.sim.query.appointmentBook()
  let data: GateBookData | null = null
  for (let n = 0; n <= log.length + 499; n += 500) data = reader.read(log.slice(0, n) as EngineEvent[], plan)
  expect(data).toEqual(booked.data)
})

it('without a booking system it lists the trucks that have come, by the hour', () => {
  const { sim, data } = run('truck-gate-queue')
  const book = buildGateBook(data, sim.now)
  expect(book.booked).toBe(false)
  expect(book.capPerSlot).toBeNull()
  expect(book.totals.total).toBe(sim.eventLog().filter((e) => e.type === 'TruckArrived').length)
  expect(book.totals.stages.due + book.totals.late + book.unbooked).toBe(0)
  expect(buildGateBook(data, 0).rows.length).toBeLessThan(book.rows.length)
})
