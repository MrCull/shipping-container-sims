/** The expected load times (`modules/loadTimes.ts`) behind "in the way" on the yard pages. */
import { describe, expect, it } from 'vitest'
import type { SimQuery, WorkPackage } from '../engine'
import { loadTimes } from '../modules/loadTimes'

const pkg = (over: Partial<WorkPackage>): WorkPackage => ({
  id: 'P', stsId: 'STS01', vesselId: 'V001', kind: 'load', section: 'hold', bay: 1, containerIds: [], seq: 0, status: 'planned',
  releasedAt: null, startedAt: null, completedAt: null, predictedStartS: 0, predictedEndS: 0, ...over,
})
const times = (packages: WorkPackage[], nowS: number, { atQuay = ['V001'], aboard = [] as string[] } = {}) =>
  Object.fromEntries(loadTimes({ workPackages: () => packages } as unknown as SimQuery, new Set(atQuay), new Set(aboard), nowS))

describe('loadTimes', () => {
  it('has cranes on different bays, and on different ships, load at the same time', () => {
    const t = times(
      [
        pkg({ bay: 1, containerIds: ['A1', 'A2'], predictedStartS: 0, predictedEndS: 200 }),
        pkg({ bay: 9, stsId: 'STS02', containerIds: ['B1', 'B2'], predictedStartS: 0, predictedEndS: 100 }),
        pkg({ vesselId: 'V002', stsId: 'STS03', containerIds: ['C1'], predictedStartS: 0, predictedEndS: 70 }),
      ],
      0,
      { atQuay: ['V001', 'V002'] },
    )
    expect(t).toEqual({ A1: 100, A2: 200, B1: 50, B2: 100, C1: 70 })
  })

  it('moves the rest of a late crane on, and leaves out what is aboard and ships not at the quay', () => {
    const t = times(
      [
        pkg({ seq: 1, containerIds: ['B1'], predictedStartS: 250, predictedEndS: 350 }),
        pkg({ seq: 0, containerIds: ['A1', 'A2'], predictedStartS: 0, predictedEndS: 200, startedAt: 900 }),
        pkg({ vesselId: 'V002', stsId: 'STS02', containerIds: ['C1'], predictedEndS: 70 }),
      ],
      1000,
      { aboard: ['A1'] },
    )
    // A2 takes 100 s, then 50 s to the next bay
    expect(t).toEqual({ A2: 1100, B1: 1250 })
  })

  it('waits for the discharge and the hatch cover before the load', () => {
    const t = times(
      [
        pkg({ seq: 0, kind: 'discharge', containerIds: ['D1', 'D2'], predictedStartS: 0, predictedEndS: 200, startedAt: 0 }),
        pkg({ seq: 1, kind: 'hatch-replace', predictedStartS: 200, predictedEndS: 500 }),
        pkg({ seq: 2, containerIds: ['A1'], predictedStartS: 500, predictedEndS: 600 }),
      ],
      100,
      { aboard: ['D2'] },
    )
    expect(t).toEqual({ A1: 600 })
  })

  it('counts empties the same before and after they are picked', () => {
    const emptyReq = { index: 0, size: '40', line: 'X', count: 3, slotIds: [], stage: 'pending' } as const
    const next = pkg({ seq: 1, containerIds: ['B1'], predictedStartS: 300, predictedEndS: 400 })
    const before = times([pkg({ emptyReq: { ...emptyReq, slotIds: [] }, predictedEndS: 300 }), next], 0)
    const after = times([pkg({ emptyReq: { ...emptyReq, slotIds: [] }, containerIds: ['E1', 'E2', 'E3'], predictedEndS: 300 }), next], 0)
    expect([before.B1, after.B1]).toEqual([400, 400])
  })
})
