import { describe, expect, it } from 'vitest'
import { LOOKS, pairPictures, parseView, planLooks, UsageError } from '../cli/looksPlan'

describe('tt:looks views', () => {
  it('reads a custom camera, in daylight three hours in by default', () => {
    expect(parseView('bow=150,8,-10.5,90,1.15,1.42')).toEqual({
      name: 'bow',
      at: 3 * 3600,
      daylight: true,
      pose: { target: { x: 150, y: 8, z: -10.5 }, distance: 90, azimuth: 1.15, polar: 1.42 },
    })
  })

  it('reads the sim hours and the dark flag', () => {
    expect(parseView('bow=1,2,3,4,5,1@11.5')).toMatchObject({ at: 11.5 * 3600, daylight: true })
    expect(parseView('bow=1,2,3,4,5,1@14:dark')).toMatchObject({ at: 14 * 3600, daylight: false })
  })

  it.each(['bow', 'bow=1,2,3', 'bow=1,2,,4,5,1', 'bow=1,2,x,4,5,1', 'bow=1,2,3,0,5,1', '../bow=1,2,3,4,5,1', 'bow=1,2,3,4,5,1@1.2.3', 'bow=1,2,3,4,5,1@3:night'])('rejects %s', (text) => {
    expect(() => parseView(text)).toThrow(UsageError)
  })

  it('takes every fixed view by default, only the custom ones when given, and --only adds fixed ones', () => {
    const names = (only: string[] | undefined, views: string[]): string[] => planLooks(only, views).map((l) => l.name)
    expect(names(undefined, [])).toEqual(LOOKS.map((l) => l.name))
    expect(names(undefined, ['bow=1,2,3,4,5,1'])).toEqual(['bow'])
    expect(names(['quay'], ['bow=1,2,3,4,5,1'])).toEqual(['quay', 'bow'])
  })

  it('orders views by sim time, because a run only goes forward', () => {
    expect(planLooks(['night-quay'], ['late=1,2,3,4,5,1@20', 'early=1,2,3,4,5,1@1']).map((l) => l.name)).toEqual(['early', 'night-quay', 'late'])
  })

  it('rejects an unknown view and a name used twice', () => {
    expect(() => planLooks(['quai'], [])).toThrow('Unknown view: quai')
    expect(() => planLooks(['quay'], ['quay=1,2,3,4,5,1'])).toThrow('Two views are named quay')
  })
})

it('pairs the pictures both folders hold and names the rest', () => {
  expect(pairPictures(['yard.jpg', 'quay.jpg', 'notes.txt'], ['quay.jpg', 'bow.jpg'])).toEqual({ pairs: ['quay.jpg'], unpaired: ['yard.jpg', 'bow.jpg'] })
})
