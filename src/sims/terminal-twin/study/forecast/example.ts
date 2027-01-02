/** A made-up shift file (#665): what a file looks like, and a way to try the reading and the scoring without real data. */
import { REFRESH_AFTER_S } from './capture'
import { SHIFT_FILE_FORMAT, SHIFT_FILE_VERSION, type ForecastRecord, type OutcomeRecord, type ShiftFile, type ShiftRecord } from './shiftFile'
import { share } from './simulate'
import type { SplitGroup } from './types'

export const EXAMPLE_PRESET = 'Small automated'
const SHIFTS: [SplitGroup, number][] = [
  ['fit', 3],
  ['calibration', 20],
  ['test', 4],
]
const DAY_MS = 86_400_000
const FIRST_SHIFT_MS = Date.parse('2028-02-01T19:00:00Z')

/** Small whole numbers that look irregular and are the same every time. */
const pick = (n: number, k: number, least: number, most: number): number => least + Math.floor(share('example', n, k) * (most - least + 1))

/** Evening shifts of 12 hours that run past midnight, two ships each. Every number in it is made up. */
export function exampleShiftFile(): ShiftFile {
  const shifts: ShiftRecord[] = []
  const outcomes: OutcomeRecord[] = []
  let n = 0
  for (const [group, count] of SHIFTS) {
    for (let i = 1; i <= count; i++) {
      n++
      const originMs = FIRST_SHIFT_MS + n * DAY_MS
      const at = (s: number): string => new Date(originMs + s * 1000).toISOString().replace('.000Z', 'Z')
      const id = `shift-${String(n).padStart(2, '0')}`
      const forecasts: ForecastRecord[] = []
      const calls = ['call-1', 'call-2'].map((call, k) => {
        const moves = pick(n, k, 120, 260)
        const cranes = 2
        const start = 1800 + k * 7200
        const planned = start + Math.round((moves / 56) * 3600)
        const late = pick(n, k + 5, -900, 2700)
        // the same calls after an hour: a third of the error is known by then
        for (const checkpoint of ['initial', 'refresh'] as const) {
          // one call of the test shifts has no second forecast
          if (checkpoint === 'refresh' && id === 'shift-27' && call === 'call-2') continue
          const madeAt = checkpoint === 'initial' ? start : start + REFRESH_AFTER_S
          forecasts.push({ call, checkpoint, madeAt: at(madeAt), state: 'observed', finish: at(planned + (checkpoint === 'initial' ? 0 : Math.round(late / 3))), cranes, remainingMoves: checkpoint === 'initial' ? moves : moves - 50, revision: 1, predictor: 'example planner 1' })
        }
        outcomes.push({ study: 'made-up example', shift: id, call, milestone: 'handling-complete', at: at(planned + late), provenance: 'assumed' })
        return { id: call, sizeClass: 'feeder', arrival: at(start - 1800), discharge: Math.ceil(moves / 2), load: Math.floor(moves / 2), provenance: 'assumed' as const }
      })
      shifts.push({
        id,
        group,
        workload: 'normal',
        origin: at(0),
        asOf: at(0),
        inventory: {
          provenance: 'assumed',
          boxes: [
            { id: 'box-1', size: '40', slot: 'B01:03-2-1' },
            { id: 'box-2', size: '40HC', slot: 'B01:03-2-2' },
            { id: 'box-3', size: '20', slot: 'B02:01-1-1' },
          ],
        },
        equipment: { provenance: 'assumed', quayCranes: [{ id: 'STS01', available: true }, { id: 'STS02', available: true }, { id: 'STS03', available: false }] },
        calls,
        bookings: { provenance: 'assumed', trucks: [{ id: 'truck-1', at: at(3600 + n * 60), job: 'collect', box: 'box-2' }, { id: 'truck-2', at: at(5400), job: 'deliver' }] },
        forecasts,
      })
    }
  }
  return { format: SHIFT_FILE_FORMAT, version: SHIFT_FILE_VERSION, study: 'made-up example', basis: 'synthetic', timeZone: 'Europe/Madrid', layout: { preset: EXAMPLE_PRESET }, shifts, outcomes }
}
