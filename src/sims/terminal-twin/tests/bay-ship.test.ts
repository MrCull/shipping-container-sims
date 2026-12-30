import { describe, expect, it } from 'vitest'
import { createSimulation } from '../engine'
import { buildShipCards, SHIP_CELLS, shipStatuses, type BayCard } from '../modules/bayShip'
import { BAY_PLANS, buildBayView, remainingByPlan, type BayPlan, type BayViewData, type CellStatus } from '../modules/bayView'
import { collectBayViewData } from '../modules/bayViewData'
import { fixtures } from '../scenario/fixtures'
import type { ScenarioConfig } from '../scenario/types'
import { isCellUsable, VESSEL_CLASSES } from '../scenario/vesselClasses'

const config = fixtures['rob-bays'] as ScenarioConfig
const sim = createSimulation(config, {}, { invariants: { sweepEvery: 500 } })
/** A copy: the engine goes on writing to its own slots. */
const read = (): BayViewData => structuredClone(collectBayViewData(sim.query, 'V001', config))
const before = read()
sim.runUntil({ moves: 4 })
sim.runUntil({ eventType: 'StsPicked' })
const during = read()
sim.runUntil({ moves: 14 })
const later = read()

const spec = VESSEL_CLASSES[before.sizeClass]
const squares = (path: string): number => path.split('M').length - 1
const drawn = (c: BayCard): number => SHIP_CELLS.reduce((n, k) => n + squares(c.paths[k]), 0)
const WORK: CellStatus[] = ['rob', 'done', 'planned-discharge', 'planned-load', 'in-progress']

/** The same cells read from the one-bay view: the state that says most of each position's 40 ft cell or two halves. */
function fromBayViews(data: BayViewData, plan: BayPlan): Map<string, CellStatus> {
  const out = new Map<string, CellStatus>()
  for (let bay = 0; bay < spec.bays; bay++) {
    for (const s of buildBayView(data, bay, { colourMode: 'default', plan }).sections) {
      for (const p of s.tiers.flatMap((t) => t.positions)) {
        const most = Math.max(...p.cells.map((c) => WORK.indexOf(c.status)))
        if (most >= 0) out.set(`${bay}:${p.row}:${p.tier}`, WORK[most])
      }
    }
  }
  return out
}
const sorted = (m: Map<string, CellStatus>): [string, CellStatus][] => [...m].sort(([a], [b]) => a.localeCompare(b))

describe('the whole ship as bay cards', () => {
  it.each(BAY_PLANS)('shows every cell of the %s plan in the state the one-bay view gives it, before and during the work', (plan) => {
    for (const data of [before, during, later]) expect(sorted(shipStatuses(data, plan))).toEqual(sorted(fromBayViews(data, plan)))
    expect(new Set(shipStatuses(during, 'discharge').values())).toEqual(new Set(['rob', 'planned-discharge', 'in-progress', 'done']))
  })

  it('tells boxes staying aboard from empty cells, unless they are hidden', () => {
    const count = (rob: 'grey' | 'hide', k: 'aboard' | 'empty') => buildShipCards(before, 'discharge', rob).cards.reduce((n, c) => n + squares(c.paths[k]), 0)
    const cells = new Set(before.robBoxes.map((b) => `${b.bay}:${b.row}:${b.tier}`)).size
    expect(count('grey', 'aboard')).toBe(cells)
    expect(count('hide', 'aboard')).toBe(0)
    expect(count('hide', 'empty')).toBe(count('grey', 'empty') + cells)
  })

  it('draws a 20 ft box that is only in the fore half', () => {
    const slot = before.slots.find((s) => s.purpose === 'discharge')!
    const fore = { ...slot, half: 'fore' as const }
    const only = { ...before, slots: [fore], shared: undefined, robBoxes: [] }
    const card = buildShipCards(only, 'discharge').cards.find((c) => c.bay === slot.bay)!
    expect(squares(card.paths.toMove)).toBe(1)
    expect(card).toMatchObject({ state: 'toGo', total: 1, done: 0 })
  })

  it('gives a card per bay, bow first, each with every cell inside the hull drawn once', () => {
    const { cards } = buildShipCards(before, 'discharge')
    expect(cards).toHaveLength(spec.bays)
    expect(cards.map((c) => c.number)).toEqual(cards.map((c) => c.number).toSorted((a, b) => a - b))
    let usable = 0
    for (let tier = 0; tier < spec.holdTiers + spec.deckTiers; tier++) for (let row = 0; row < spec.rows; row++) if (isCellUsable(spec, row, tier)) usable++
    for (const c of cards) expect(drawn(c)).toBe(usable)
  })

  it('counts both plans on every card whichever is shown, and tells no work from finished', () => {
    for (const data of [before, during, later]) {
      const [a, b] = BAY_PLANS.map((p) => buildShipCards(data, p).cards.map(({ done, total, state, cranes }) => ({ done, total, state, cranes })))
      expect(a).toEqual(b)
      const left = remainingByPlan(data)
      expect(a.reduce((n, c) => n + c.total - c.done, 0)).toBe(left.discharge + left.load)
      for (const c of a) expect(c.state).toBe(c.total === 0 ? 'none' : c.done === c.total ? 'finished' : 'toGo')
    }
    expect(buildShipCards(before, 'load').cards.some((c) => c.state === 'none')).toBe(true) // the bays that stay aboard
  })

  it('keeps the path text of a bay that did not change, so only the others are drawn again', () => {
    const [a, b] = [before, during].map((d) => buildShipCards(d, 'discharge').cards)
    const same = a.filter((c, i) => SHIP_CELLS.every((k) => c.paths[k] === b[i].paths[k])).length
    expect(same).toBeGreaterThan(0)
    expect(same).toBeLessThan(a.length)
  })
})
