// @vitest-environment happy-dom
/** The drawing of the track on the Trains page (#687): a long train in rows, every wagon numbered, each box with its length. */
import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, expect, it } from 'vitest'
import TrackDrawing from '../../components/info/TrackDrawing.vue'
import { infoPageDef } from '../../components/info/pages'
import { createSimulation } from '../../engine'
import { collectTrains, currentTrain } from '../../modules/trains'
import { fixtures } from '../../scenario/fixtures'

/** The Trains page's figures of a fixture with its train at work. */
function at(name: string, time: number) {
  const config = fixtures[name]
  const sim = createSimulation(config)
  sim.runUntil({ time })
  const data = collectTrains(sim.query, config, time)
  return { rail: config.rail!, data, train: currentTrain(data)! }
}
type Scene = ReturnType<typeof at>
const flat = at('train-in-and-out', 8700)

let wrapper: VueWrapper | null = null
afterEach(() => wrapper?.unmount())

function draw({ rail, data, train }: Scene): HTMLElement {
  wrapper = mount(TrackDrawing, { props: { train, row: data.row, rail, waitsOn: data.waitsOn }, attachTo: document.body })
  return wrapper.element.parentElement as HTMLElement
}
const texts = (host: HTMLElement, selector: string): string[] => [...host.querySelectorAll(selector)].map((e) => e.textContent!)

it('draws each box on the train and beside it once, with its length', () => {
  const { train, data } = flat
  const host = draw(flat)
  expect(host.querySelectorAll('svg')).toHaveLength(1)
  const sizes = [...train.boxes.filter((b) => b.place === 'train').map((b) => b.size), ...data.row.flatMap((p) => p.size ?? [])]
  expect(sizes.length).toBeGreaterThan(0)
  expect(texts(host, '.box text').sort()).toEqual(sizes.map((s) => (s === '20' ? '20' : '40')).sort())
  expect(host.querySelectorAll('.free')).toHaveLength(data.row.filter((p) => p.containerId === null).length + 1) // and the key
})

it('goes on in the next row with a long train, and numbers every wagon', () => {
  const host = draw({ ...flat, rail: { ...flat.rail, wagons: 30 } })
  expect(host.querySelectorAll('svg').length).toBeGreaterThan(1)
  expect(texts(host, '.number')).toEqual(Array.from({ length: 30 }, (_, i) => String(i + 1)))
})

it('puts the upper box of a double-stacked well on top of the lower one', () => {
  const well = at('train-double-stacked', 8700)
  const host = draw(well)
  const on = well.train.boxes.filter((b) => b.place === 'train')
  expect(on.some((b) => b.deck === 1)).toBe(true)
  const feet = [...host.querySelectorAll('.box.at-in, .box.at-train')].slice(0, on.length).map((g) => Number(g.getAttribute('transform')!.match(/ ([-\d.]+)\)/)![1]))
  const floor = Math.max(...feet)
  on.forEach((b, i) => (b.deck === 1 ? expect(floor - feet[i]).toBeGreaterThan(2.5) : expect(feet[i]).toBeCloseTo(floor)))
})

it('has the whole width of the window for its page', () => {
  expect(infoPageDef({ page: 'trains' }, fixtures['train-in-and-out'])!.wide).toBe(true)
})
