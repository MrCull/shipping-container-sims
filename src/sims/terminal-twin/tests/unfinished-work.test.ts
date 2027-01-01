/** What the final report counts as left unfinished (#637): nothing still to come, no truck twice, no truck that is out. */
import { expect, it } from 'vitest'
import type { KpiReport, TruckState } from '../engine'
import { trucksLeaving, unfinishedWork } from '../modules/unfinishedWork'

const kpis = (k: object) => k as unknown as KpiReport
const ship = (arrivedAtS: number | null, departedAtS: number | null) => ({ arrivedAtS, departedAtS })

it('counts ships that are here, trains not ready and trucks by where they are', () => {
  const left = unfinishedWork(
    kpis({ vessels: { a: ship(null, null), b: ship(5, null), c: ship(5, 9) }, rail: { trains: { x: { readyS: null }, y: { readyS: 4 } } }, landside: { gateQueue: 3, trucksInside: 10 } }),
    2,
  )
  expect(left).toEqual({ ships: 1, trains: 1, trucks: { queued: 3, past: 5 } })
})

it('has nothing to say about trains and trucks where there are none', () => {
  expect(unfinishedWork(kpis({ vessels: {} }), 0)).toEqual({ ships: 0, trains: null, trucks: null })
})

it('takes a truck through the out gate as gone, and never a rail tractor as a truck', () => {
  const plan = (type: string, more = {}) => ({ plan: [{ type }], ...more }) as unknown as TruckState
  expect(trucksLeaving([plan('TruckDeparted'), plan('TruckGateOut'), plan('TruckDeparted', { tractor: {} }), { plan: [] } as unknown as TruckState])).toBe(1)
})
