import { describe, expect, it } from 'vitest'
import { UsageError } from '../cli/looksPlan'
import { beforeShot, planWindow } from '../cli/windowPlan'

describe('tt:window command line', () => {
  it('defaults to the peak day at three hours, light, at scale 1', () => {
    expect(planWindow(['bookings', '--open', 'tt-gatehouse-button'])).toEqual({
      label: 'bookings',
      scenario: 'TTI Algeciras, peak day',
      time: 10_800,
      open: [{ testid: 'tt-gatehouse-button' }],
      hold: false,
      sizes: [{ viewport: { width: 1440, height: 900 }, pictures: [{ name: 'bookings', theme: 'light' }] }],
      scale: 1,
    })
  })

  it('reads the clicks in order and every option', () => {
    const argv = ['a', '--select', 'STS01', '--open', 'x, y=weight', '--scenario', 'tracer-1sts-10-boxes', '--time', '330.5', '--size', '390x844', '--theme', 'dark', '--scale', '2', '--base', 'http://localhost:5174/']
    expect(planWindow(argv)).toEqual({
      label: 'a',
      scenario: 'tracer-1sts-10-boxes',
      time: 330.5,
      select: 'STS01',
      open: [{ testid: 'x' }, { testid: 'y', choose: 'weight' }],
      hold: false,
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

  it('names the pictures of the commit before apart from its own', () => {
    const shot = planWindow(['a', '--hold', '--before', 'origin/main', '--hover', 'h', '--crop', 'c', '--theme', 'light,dark'])
    expect(shot).toMatchObject({ hold: true, before: 'origin/main', hover: 'h', crop: 'c' })
    expect(beforeShot(shot).sizes[0]!.pictures.map((p) => p.name)).toEqual(['a-light-1440x900-before', 'a-dark-1440x900-before'])
  })

  it.each([[[]], [['a', '--open', 'x=']], [['a', '--open', '=x']], [['a', '--open', 'x=y=z']], [['a', '--base', 'http://localhost:1', '--hold']], [['a', 'b']], [['../a']], [['a', '--open', 'x,']], [['a', '--size', '100']], [['a', '--size', '100x100,']], [['a', '--theme', 'blue']], [['a', '--theme', 'light,blue']], [['a', '--scale', '0']], [['a', '--time', 'noon']]])('refuses %j', (argv) => {
    expect(() => planWindow(argv)).toThrow(UsageError)
  })
})
