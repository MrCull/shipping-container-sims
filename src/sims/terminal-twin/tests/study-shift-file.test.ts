/** Shift files (#665): the made-up example goes round, and every mistake is named with its record. */
import { describe, expect, it } from 'vitest'
import { evaluateForecasts } from '../study/forecast/evaluate'
import { exampleShiftFile } from '../study/forecast/example'
import { momentsOf, readShiftFile, type ShiftFile } from '../study/forecast/shiftFile'
import { presets } from '../terminals/presets'

const layoutOf = (name: string) => presets[name]?.() ?? null
const read = (change: (f: ShiftFile) => void = () => {}) => {
  const f = exampleShiftFile()
  change(f)
  return readShiftFile(JSON.parse(JSON.stringify(f)), layoutOf)
}
const wrong = (change: (f: ShiftFile) => void): [string, string][] => read(change).errors.map((e) => [e.record, e.code])

describe('a shift file', () => {
  it('the example goes from file to report, and is called made up', () => {
    const { data, errors, excluded } = read()
    expect([errors, excluded]).toEqual([[], []])
    const r = evaluateForecasts(data!)
    expect(r.basis).toBe('synthetic')
    expect(r.scores.map((s) => [s.checkpoint, s.predictor, s.calls, s.ranges])).toEqual([['initial', 'plan', 8, 8], ['initial', 'rate', 8, 8], ['refresh', 'plan', 7, 7], ['refresh', 'rate', 7, 7]])
    expect(r.skipped).toEqual([{ workload: 'normal', checkpoint: 'refresh', reason: 'no-observed-state', calls: 1 }])
  })

  it('a ship that was done within the hour has no gap in its record, and is counted', () => {
    const { data } = read((f) => {
      const first = f.shifts[26].forecasts.find((x) => x.call === 'call-2')!
      f.outcomes[53].at = new Date(Date.parse(first.madeAt) + 2400_000).toISOString()
    })
    const r = evaluateForecasts(data!)
    expect(r.skipped).toEqual([{ workload: 'normal', checkpoint: 'refresh', reason: 'completed-before', calls: 1 }])
    expect(r.censored.finishedBeforeRefresh).toBe(1)
  })

  it('two shifts that start on one date are one day, whatever their ships', () => {
    // the morning before one of the evenings, as the clocks at the terminal have it
    const morning = (k: number, group: 'calibration' | 'test') => (f: ShiftFile) => {
      const copy = structuredClone(f.shifts[k])
      const earlier = JSON.parse(JSON.stringify(copy), (_, v) => (typeof v === 'string' && /^\d{4}-.*Z$/.test(v) ? new Date(Date.parse(v) - 12 * 3600_000).toISOString() : v)) as typeof copy
      earlier.calls[0].discharge++
      f.shifts.push({ ...earlier, id: 'morning', group })
    }
    const same = evaluateForecasts(read(morning(5, 'calibration')).data!)
    expect(same.split.calibration.shifts).toHaveLength(21)
    expect(same.split.calibration.days).toHaveLength(20)
    const across = read(morning(23, 'calibration'))
    expect(across.errors).toEqual([])
    expect(() => evaluateForecasts(across.data!)).toThrow('one day cannot be in two groups')
  })

  it('runs past midnight and reads offsets', () => {
    const { data } = read((f) => (f.outcomes[0].at = f.outcomes[0].at!.replace('Z', '+00:00')))
    expect(data).toEqual(read().data)
    expect(data!.outcomes.some((o) => data!.shifts.find((s) => s.id === o.shift)!.originMs! % 86_400_000 + o.finishS! * 1000 > 86_400_000)).toBe(true)
  })

  it('a local time needs its offset, and is named when it comes twice or not at all', () => {
    expect(wrong((f) => (f.shifts[0].calls[0].arrival = '2028-02-02T20:00:00'))).toEqual([['shifts[0].calls[0].arrival', 'no-offset']])
    expect(wrong((f) => (f.shifts[0].calls[0].arrival = '2028-10-29T02:30:00'))).toEqual([['shifts[0].calls[0].arrival', 'ambiguous-time']])
    expect(wrong((f) => (f.shifts[0].calls[0].arrival = '2028-02-30T20:00:00Z'))).toEqual([['shifts[0].calls[0].arrival', 'bad-time']])
    expect(['2028-10-29T02:30:00', '2028-03-26T02:30:00', '2028-06-01T12:00:00'].map((x) => momentsOf(x, 'Europe/Madrid'))).toEqual([2, 0, 1])
    expect(momentsOf('2028-10-29T02:30:00', 'UTC')).toBe(1)
  })

  it('a box stands in one place, on another box, inside the layout', () => {
    const boxes = (f: ShiftFile) => f.shifts[0].inventory.boxes
    const at = 'shifts[0].inventory.boxes'
    expect(wrong((f) => (boxes(f)[2].id = 'box-1'))).toEqual([[`${at}[2]`, 'duplicate-custody']])
    expect(wrong((f) => (boxes(f)[2].slot = 'B01:04-2-1'))).toEqual([[`${at}[2].slot`, 'conflicting-custody']])
    expect(wrong((f) => (boxes(f)[2].slot = 'B02:01-1-2'))).toEqual([[`${at}[2].slot`, 'bad-slot']])
    expect(wrong((f) => (boxes(f)[2].slot = 'B99:01-1-1'))).toEqual([[`${at}[2].slot`, 'bad-slot']])
    expect(wrong((f) => (boxes(f)[2].slot = 'somewhere'))).toEqual([[`${at}[2].slot`, 'bad-slot']])
    expect(wrong((f) => (boxes(f)[2].state = 'damaged'))).toEqual([[`${at}[2].state`, 'unsupported']])
    expect(wrong((f) => f.shifts[0].bookings.trucks.push({ id: 'truck-3', at: f.shifts[0].origin, job: 'collect', box: 'box-2' }))).toEqual([['shifts[0].bookings.trucks[2].box', 'conflicting-custody']])
  })

  it('the inputs are those of the start, and the same clock runs through', () => {
    expect(wrong((f) => (f.shifts[0].asOf = f.shifts[1].origin))).toEqual([['shifts[0].asOf', 'time-origin']])
    expect(wrong((f) => (f.shifts[0].forecasts[0].madeAt = '2028-01-01T00:00:00Z')).map((e) => e[1])).toContain('time-origin')
  })

  it('an outcome before a forecast of open work, of another study, or there twice', () => {
    expect(wrong((f) => (f.outcomes[0].at = f.shifts[0].origin))).toEqual([['outcomes[0].at', 'outcome-before-forecast']])
    expect(wrong((f) => (f.outcomes[0].study = 'other'))).toEqual([['outcomes[0].study', 'unknown-study']])
    expect(wrong((f) => f.outcomes.push(f.outcomes[0]))).toEqual([['outcomes[54]', 'duplicate-id']])
  })

  it('learns nothing from what was not known yet', () => {
    expect(wrong((f) => (f.shifts[3].group = 'test')).map((e) => e[1])).toEqual(['order'])
  })

  it('the same ships and trucks are the same day under any name', () => {
    const { data } = read((f) => {
      const copy = structuredClone(f.shifts[0])
      const days = Date.parse('2028-04-01T19:00:00Z') - Date.parse(copy.origin)
      const moved = JSON.parse(JSON.stringify(copy), (_, v) => (typeof v === 'string' && /^\d{4}-.*Z$/.test(v) ? new Date(Date.parse(v) + days).toISOString() : v)) as typeof copy
      f.shifts.push({ ...moved, id: 'renamed', group: 'test' })
    })
    expect(() => evaluateForecasts(data!)).toThrow('one day cannot be in two groups')
  })

  it('leaves out what does not compare, and says so', () => {
    const departed = read((f) => (f.outcomes[53].milestone = 'departed'))
    expect(departed.excluded).toMatchObject([{ record: 'outcomes[53]', code: 'departure-only' }])
    expect(evaluateForecasts(departed.data!).scores[0]).toMatchObject({ calls: 7, missing: 1 })
    const late = read((f) => (f.shifts[26].forecasts[1].madeAt = f.shifts[26].forecasts[1].finish))
    expect(late.excluded).toMatchObject([{ record: 'shifts[26].forecasts[1]', code: 'not-at-checkpoint' }])
  })

  it('only measured outcomes and states a planner could see make an observed study', () => {
    const r = read((f) => {
      f.basis = 'observed'
      f.outcomes.slice(1).forEach((o) => (o.provenance = 'measured'))
      f.shifts[0].forecasts[1].state = 'simulated'
    })
    expect(r.excluded.map((e) => [e.record, e.code])).toEqual([['shifts[0].forecasts[1]', 'no-observed-state'], ['outcomes[0]', 'not-measured']])
    expect(evaluateForecasts(r.data!).basis).toBe('observed')
    // nothing measured at all: not an observed study
    expect(wrong((f) => (f.basis = 'observed'))).toEqual([['outcomes', 'no-measured-outcome']])
    // nor with one of a shift that is only learned from, or of a ship still at work
    for (const [i, at] of [[0, undefined], [53, null]] as const)
      expect(wrong((f) => {
        f.basis = 'observed'
        f.outcomes[i].provenance = 'measured'
        if (at === null) f.outcomes[i].at = null
      })).toEqual([['outcomes', 'no-measured-outcome']])
  })

  it('anything else than a shift file is refused, not thrown', () => {
    for (const x of [null, 3, [], {}, { format: 'terminal-twin-shift-study', version: 2 }]) expect(readShiftFile(x, layoutOf)).toMatchObject({ data: null, errors: [{ code: 'schema' }] })
    const bare = readShiftFile({ format: 'terminal-twin-shift-study', version: 1, shifts: [{}, 4], outcomes: 1, layout: { preset: 'Small automated' } }, layoutOf)
    expect(bare.data).toBeNull()
    expect(bare.errors.every((e) => e.record !== '' && e.message !== '')).toBe(true)
    expect(wrong((f) => (f.layout.preset = 'nowhere'))).toEqual([['layout.preset', 'unknown-layout']])
    expect(wrong((f) => (f.shifts[0].equipment.quayCranes[0].id = 'STS99'))).toEqual([['shifts[0].equipment.quayCranes[0].id', 'unknown-crane']])
  })
})
