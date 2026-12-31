/** #563: a ship waits for cranes about to come free when that gets it finished sooner (`quay.waitForCranes`, both TTI presets). */
import { describe, expect, it } from 'vitest'
import { soonerByWaiting, type WaitCrane } from '../engine'
import { PEAK_DAY_PRESET_NAME, presets, SMALL_PRESET_NAME, TTI_PRESET_NAME } from '../terminals/presets'

const HOUR = 3600
const free: WaitCrane = { able: true, freeInS: 0, side: 0 }
/** A crane at work on a ship nearer the quay start, free in `hours`. */
const busy = (hours: number, side = -1): WaitCrane => ({ able: true, freeInS: hours * HOUR, side })

describe('a ship that could wait for more cranes', () => {
  it('is on in the TTI presets only', () => {
    expect([PEAK_DAY_PRESET_NAME, TTI_PRESET_NAME, SMALL_PRESET_NAME].map((n) => presets[n]().quay.waitForCranes ?? false)).toEqual([true, true, false])
  })

  it('waits as the fourth ship of the peak day should: one crane free, three more within 4 hours, 38 crane hours of work', () => {
    // STS101 to 104 are free too, but would have to pass the cranes still at work
    const cranes = [free, free, free, free, busy(2.8), busy(3), busy(3.6), free]
    expect(soonerByWaiting(cranes, 4, 38 * HOUR)).toBe(true)
  })

  it('starts when the others stay away for too long, or the work is small', () => {
    expect(soonerByWaiting([busy(30), free], 2, 38 * HOUR)).toBe(false)
    expect(soonerByWaiting([busy(3), free], 2, 2 * HOUR)).toBe(false)
  })

  it('starts with all the cranes it may have, and never waits when none is free', () => {
    expect(soonerByWaiting([free, free, busy(1, 1)], 2, 38 * HOUR)).toBe(false)
    expect(soonerByWaiting([busy(1), busy(1)], 2, 38 * HOUR)).toBe(false)
  })

  it('leaves out a crane that cannot work the ship', () => {
    expect(soonerByWaiting([{ ...busy(1), able: false }, free], 2, 38 * HOUR)).toBe(false)
  })
})
