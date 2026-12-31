/** The numbers painted at the truck places beside the gate (#577); the drivers' shelters: `truck-path.test.ts`. */
import { describe, expect, it } from 'vitest'
import { stencilNumber } from '../modules/truckPlaceSigns'

describe('the truck places beside the gate', () => {
  it('paint a number as separate bars within its height', () => {
    expect(stencilNumber(1, 2)).toHaveLength(2)
    expect(stencilNumber(8, 2)).toHaveLength(7)
    const twelve = stencilNumber(12, 2)
    expect(twelve).toHaveLength(7)
    expect(twelve.every((p) => Math.abs(p.z) + p.d / 2 <= 1.001)).toBe(true)
  })
})
