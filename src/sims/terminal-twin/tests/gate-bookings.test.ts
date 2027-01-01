/**
 * Truck bookings at the gatehouse (`modules/gateBookings.ts`): the visits read from the event log agree with the engine's
 * own KPIs, nothing later than the display time shows, and grouping and filtering count every truck once.
 */
import { describe, expect, it } from 'vitest'
import { createSimulation, type EngineEvent } from '../engine'
import { fixtures } from '../scenario/fixtures'
import { buildGateBook, createGateBookReader, filterRows, gateInsights, gatePulse, GATE_GROUPS, GATE_PHASES, GATE_SORTS, groupRows, meanVisit, sortRows, type GateBookData, type GateFilter } from '../modules/gateBookings'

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
    expect(book.totals.stages).toEqual({ due: book.totals.total, gate: 0, inside: 0, gone: 0, absent: 0 })
    for (const r of book.rows) expect([r.truckId, r.arrivedS, r.blockId, r.vesselId, r.totalS, r.boxes.length, r.late]).toEqual([null, null, null, null, null, 0, false])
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

describe('what the overview says', () => {
  it('splits a visit into parts that add up to arrival to gate-out, as the engine counts it', () => {
    const { sim, data } = booked
    const gone = buildGateBook(data, sim.now).rows.filter((r) => r.stage === 'gone')
    for (const r of gone) {
      expect(GATE_PHASES.every((p) => r.phases![p] >= 0)).toBe(true)
      expect(r.totalS).toBeCloseTo(r.outS! - r.arrivedS!, 6)
    }
    const waits = new Map(sim.eventLog().flatMap((e) => (e.type === 'TruckGateStarted' ? [[e.payload.truckId, e.payload.queueWaitS] as const] : [])))
    for (const r of gone) expect(r.waitS).toBeCloseTo(waits.get(r.truckId!)!, 2)
    const visit = meanVisit(buildGateBook(data, sim.now))!
    expect(GATE_PHASES.reduce((n, p) => n + visit.phases[p], 0)).toBeCloseTo(visit.totalS, 6)
  })

  /** One truck per entry: its minutes at the gate and then inside, and when it left (null: still here). */
  function visits(list: { gateMin: number; insideMin: number; outS: number | null }[]): GateBookData {
    return {
      booked: false, slotS: 3600, slots: 1, capPerSlot: null, refused: 0, moved: 0, maxLateS: null,
      visits: list.map((v, i) => {
        const arrivedS = (v.outS ?? 7000) - (v.gateMin + v.insideMin) * 60
        const gateStartS = arrivedS + v.gateMin * 60
        return { bookingId: null, slot: 0, transaction: 'dropEmpty' as const, bookedTransaction: null, truckId: `T${i}`, boxes: [], vesselId: null, arrivedS, gateStartS, gateInS: gateStartS, blockId: null, blockS: null, stallS: gateStartS, doneS: gateStartS, outS: v.outS }
      }),
    }
  }
  const oneToTwenty = Array.from({ length: 20 }, (_, i) => ({ gateMin: 0, insideMin: 20 - i, outS: 6000 }))

  it('has the P50 and P95 of the whole visits that ended in the last hour, by nearest rank (#639)', () => {
    expect(meanVisit(buildGateBook(visits(oneToTwenty), 7200))).toMatchObject({ trucks: 20, p50S: 600, p95S: 19 * 60 })
    // a truck still here, one that leaves later than the time shown, and one that left over an hour ago change nothing
    const more = [...oneToTwenty, { gateMin: 50, insideMin: 50, outS: null }, { gateMin: 50, insideMin: 50, outS: 7300 }, { gateMin: 50, insideMin: 9, outS: 3600 }]
    expect(meanVisit(buildGateBook(visits(more), 7200))).toMatchObject({ trucks: 20, p50S: 600, p95S: 19 * 60 })
    expect(meanVisit(buildGateBook(visits([{ gateMin: 12, insideMin: 18, outS: 6000 }]), 7200))).toMatchObject({ trucks: 1, p50S: 1800, p95S: 1800 })
    // rewound to before the first of them left
    expect(meanVisit(buildGateBook(visits(oneToTwenty), 5999))).toBeNull()
  })

  /** Ten trucks a slot of 30 minutes, all arriving as it starts; `admitted` of them let in, one every `everyS`. */
  function queueing(admitted: number, everyS: number): GateBookData {
    const visits = Array.from({ length: 80 }, (_, i) => {
      const slot = Math.floor(i / 10)
      const start = i < admitted ? i * everyS + 60 : null
      return { bookingId: `A${i}`, slot, transaction: 'dropEmpty' as const, bookedTransaction: i % 2 ? ('dropEmpty' as const) : ('pickImport' as const), truckId: `T${i}`, boxes: [], vesselId: null, arrivedS: slot * 1800, gateStartS: start, gateInS: start && start + 40, blockId: 'B01', blockS: start && start + 40, stallS: null, doneS: null, outS: null }
    })
    return { booked: true, slotS: 1800, slots: 8, capPerSlot: 12, refused: 0, moved: 0, maxLateS: null, visits }
  }

  it('calls a gate that lets in fewer than are booked backed up, and expects the queue to grow', () => {
    const pulse = gatePulse(buildGateBook(queueing(12, 600), 7199)) // 6 an hour against 20 booked
    expect(pulse).toMatchObject({ state: 'backed-up', waiting: 28, paceH: 6, dueNextH: 20, forecast: { kind: 'growing' } })
    expect(pulse.longestWaitS).toBe(7199 - 1800)
  })

  it('works out when a queue clears, and says nothing about a gate with no queue', () => {
    const quick = gatePulse(buildGateBook(queueing(80, 150), 1000)) // 10 came, one in every 150 s: 4 left to go
    expect(quick.forecast).toBeNull()
    const book = buildGateBook(queueing(80, 150), 600) // 24 an hour against 10 or so
    const pulse = gatePulse({ ...book, nowS: 600 })
    expect(pulse.paceH).toBeNull() // too early to quote a pace
    const later = queueing(80, 120)
    for (const v of later.visits) v.arrivedS = 0
    const clearing = gatePulse(buildGateBook(later, 3600)) // 30 an hour, nothing else to come
    expect(clearing.forecast).toEqual({ kind: 'clearing', inS: (clearing.waiting / (clearing.paceH! - clearing.dueNextH!)) * 3600 })
    // the same queue, just come: the gate runs freely, and its pace is only what came
    for (const v of later.visits) if (v.gateStartS === null || v.gateStartS > 3600) v.arrivedS = 3500
    const free = gatePulse(buildGateBook(later, 3600))
    expect(free).toMatchObject({ state: 'clear', waiting: clearing.waiting, forecast: null })
  })

  it('finds the changed jobs, the punctuality and the worst slot, and each leads to its trucks', () => {
    const book = buildGateBook(queueing(12, 600), 7199)
    const found = new Map(gateInsights(book).map((i) => [i.id, i]))
    expect(found.get('swapped')).toEqual({ id: 'swapped', trucks: 20, of: 40 })
    expect(filterRows(book.rows, { ...ALL, stage: 'swapped' })).toHaveLength(20)
    const lateRows = filterRows(book.rows, { ...ALL, stage: 'late' })
    const queued = lateRows.filter((r) => r.arrivedS! < (r.slot + 1) * book.slotS).length
    expect(found.get('on-time')).toMatchObject({ late: lateRows.length, queued })
    const worst = found.get('worst-slot') as { slot: number; waitS: number }
    expect(worst.waitS).toBe(Math.max(...book.slots.map((s) => s.meanWaitS ?? 0)))
    expect(found.get('next-peak')).toMatchObject({ trucks: 10 })
  })

  it('sorts without losing trucks, the ones here now first', () => {
    const book = buildGateBook(queueing(12, 600), 7199)
    for (const by of GATE_SORTS) expect(new Set(sortRows(book.rows, by))).toEqual(new Set(book.rows))
    expect(sortRows(book.rows, 'now')[0].stage).toBe('gate')
    const waits = sortRows(book.rows, 'wait').map((r) => r.waitS ?? -1)
    expect(waits).toEqual([...waits].sort((a, b) => b - a))
  })
})
