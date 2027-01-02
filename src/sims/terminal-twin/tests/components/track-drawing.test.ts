// @vitest-environment happy-dom
/** The drawing of the track on the Trains page (#687): a long train in rows, every wagon numbered, each box with its length. */
import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, expect, it } from 'vitest'
import TrackDrawing from '../../components/info/TrackDrawing.vue'
import { createSimulation } from '../../engine'
import { collectTrains, currentTrain } from '../../modules/trains'
import { fixtures } from '../../scenario/fixtures'
import type { RailConfig } from '../../scenario/types'

const config = fixtures['train-in-and-out']
const sim = createSimulation(config)
sim.runUntil({ time: 8700 })
const data = collectTrains(sim.query, config, 8700)
const train = currentTrain(data)!

let wrapper: VueWrapper | null = null
afterEach(() => wrapper?.unmount())

function draw(rail: RailConfig): HTMLElement {
  wrapper = mount(TrackDrawing, { props: { train, row: data.row, rail, waitsOn: data.waitsOn }, attachTo: document.body })
  return wrapper.element.parentElement as HTMLElement
}
const texts = (host: HTMLElement, selector: string): string[] => [...host.querySelectorAll(selector)].map((e) => e.textContent!)

it('draws each box on the train and beside it once, with its length', () => {
  const host = draw(config.rail!)
  expect(host.querySelectorAll('svg')).toHaveLength(1)
  const sizes = [...train.boxes.filter((b) => b.place === 'train').map((b) => b.size), ...data.row.flatMap((p) => p.size ?? [])]
  expect(sizes.length).toBeGreaterThan(0)
  expect(texts(host, '.box text').sort()).toEqual(sizes.map((s) => (s === '20' ? '20' : '40')).sort())
  expect(host.querySelectorAll('.free')).toHaveLength(data.row.filter((p) => p.containerId === null).length + 1) // and the key
})

it('goes on in the next row with a long train, and numbers every wagon', () => {
  const host = draw({ ...config.rail!, wagons: 30 })
  expect(host.querySelectorAll('svg').length).toBeGreaterThan(1)
  expect(texts(host, '.number')).toEqual(Array.from({ length: 30 }, (_, i) => String(i + 1)))
})
