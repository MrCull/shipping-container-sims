import { describe, expect, it } from 'vitest'
import { UsageError } from '../cli/looksPlan'
import { planWindow } from '../cli/windowPlan'

describe('tt:window command line', () => {
  it('defaults to the peak day at three hours, light, at scale 1', () => {
    expect(planWindow(['bookings', '--open', 'tt-gatehouse-button'])).toEqual({
      label: 'bookings',
      scenario: 'TTI Algeciras, peak day',
      time: 10_800,
      open: ['tt-gatehouse-button'],
      sizes: [{ viewport: { width: 1440, height: 900 }, pictures: [{ name: 'bookings', theme: 'light' }] }],
      scale: 1,
    })
  })

  it('reads the clicks in order and every option', () => {
    const argv = ['a', '--select', 'STS01', '--open', 'x, y', '--scenario', 'tracer-1sts-10-boxes', '--time', '330.5', '--size', '390x844', '--theme', 'dark', '--scale', '2', '--base', 'http://localhost:5174/']
    expect(planWindow(argv)).toEqual({
      label: 'a',
      scenario: 'tracer-1sts-10-boxes',
      time: 330.5,
      select: 'STS01',
      open: ['x', 'y'],
      sizes: [{ viewport: { width: 390, height: 844 }, pictures: [{ name: 'a', theme: 'dark' }] }],
      scale: 2,
      base: 'http://localhost:5174',
    })
  })

  it('takes a picture per size and theme, each under its own name', () => {
    const { sizes } = planWindow(['a', '--theme', 'light,dark', '--size', '1280x720,390x844'])
    expect(sizes.map((s) => s.pictures.map((p) => p.name))).toEqual([
      ['a-light-1280x720', 'a-dark-1280x720'],
      ['a-light-390x844', 'a-dark-390x844'],
    ])
    expect(sizes[1]!.viewport).toEqual({ width: 390, height: 844 })
  })

  it.each([[[]], [['a', 'b']], [['../a']], [['a', '--open', 'x,']], [['a', '--size', '100']], [['a', '--size', '100x100,']], [['a', '--theme', 'blue']], [['a', '--theme', 'light,blue']], [['a', '--scale', '0']], [['a', '--time', 'noon']]])('refuses %j', (argv) => {
    expect(() => planWindow(argv)).toThrow(UsageError)
  })
})
