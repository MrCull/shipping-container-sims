import { describe, expect, it } from 'vitest'
import { isSoftware, resultName, runOrder } from '../cli/frameBenchPlan'

const ARC = 'ANGLE (Intel, Intel(R) Arc(TM) 130V GPU (8GB) (0x000064A0) Direct3D11 vs_5_0 ps_5_0, D3D11)'

describe('tt:frame-bench plan', () => {
  it('reverses every second pass', () => {
    expect(runOrder(1, 1)).toEqual([0])
    expect(runOrder(2, 1)).toEqual([0, 1])
    expect(runOrder(2, 2)).toEqual([0, 1, 1, 0])
  })

  it('names a result by its time, card and commit', () => {
    expect(resultName('2026-12-26T02:43:54.347Z', ARC, '22a16fc')).toBe('terminal-twin-benchmark-20261226T024354Z-headless-intel-arc-130v-gpu-8gb-22a16fc.json')
    expect(resultName('2026-12-26T02:43:54.347Z', 'Apple M3', 'abc')).toContain('-headless-apple-m3-abc.json')
  })

  it('tells software drawing from a real card', () => {
    expect(isSoftware(ARC)).toBe(false)
    expect(isSoftware('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))')).toBe(true)
    expect(isSoftware(null)).toBe(true)
  })
})
