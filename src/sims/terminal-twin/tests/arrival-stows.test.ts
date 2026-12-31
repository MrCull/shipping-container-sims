/**
 * Arrival stows (spec #134, #148): a vessel that arrives with boxes looks like a really stowed ship. Across every
 * preset and fixture: nothing floats, heavier boxes sit lower, one port of loading is a block of bays, fixtures keep
 * their exact box counts, and a normal scenario arrives 60 to 80 % full (discharge plus ROB boxes).
 */
import { describe, expect, it } from 'vitest'
import { planCargo, type PlannedContainer, type PlannedSlot } from '../scenario/bayPlan'
import { grossKgOf } from '../scenario/containerProps'
import { fixtures } from '../scenario/fixtures'
import { presets } from '../terminals/presets'
import { arrivalRobBayCount, arrivalStowOf, layeredRobCellsPerBay, NORMAL_ARRIVAL_FILL, validateRob } from '../scenario/robBays'
import { generateVessels } from '../scenario/vesselGenerator'
import type { ScenarioConfig } from '../scenario/types'
import { robStackFloors } from '../scenario/stackFloors'
import { cellCapacity, isStackBase, vesselClass } from '../scenario/vesselClasses'

const fixtureList = Object.entries(fixtures) as [string, ScenarioConfig][]
const presetList = Object.entries(presets).map(([name, make]) => [name, make()] as [string, ScenarioConfig])
const all = [...fixtureList, ...presetList]

const key = (s: { bay: number; row: number; tier: number }) => `${s.bay}:${s.row}:${s.tier}`

interface Cell {
  bay: number
  row: number
  tier: number
  deck: boolean
  kind: 'pair' | 'full' | 'lone'
  kg: number
  pols: Set<string>
}

/** The occupied discharge cells of a vessel with the boxes in them. */
function arrivalCells(plan: ReturnType<typeof planCargo>, vesselId: string): Cell[] {
  const slots = new Map(plan.slots.map((s) => [s.id, s]))
  const cells = new Map<string, Cell>()
  const boxes = plan.containers.filter((c): c is PlannedContainer => c.flow === 'discharge' && c.vesselId === vesselId)
  for (const c of boxes) {
    const s = slots.get(c.slotId) as PlannedSlot
    const cell = cells.get(key(s)) ?? { bay: s.bay, row: s.row, tier: s.tier, deck: s.deck, kind: s.half === null ? 'full' : 'lone', kg: 0, pols: new Set<string>() }
    if (cell.kind === 'lone' && cells.has(key(s))) cell.kind = 'pair'
    cell.kg += grossKgOf(c.props as NonNullable<PlannedContainer['props']>)
    cell.pols.add((c.props as NonNullable<PlannedContainer['props']>).pol)
    cells.set(key(s), cell)
  }
  return [...cells.values()]
}

describe.each(all)('arrival stow of %s', (_name, config) => {
  const plan = planCargo(config, config.seed)

  it('leaves no box above an empty cell (discharge and ROB boxes)', () => {
    for (const v of config.vessels) {
      const spec = vesselClass(v.sizeClass)
      const occupied = new Set([...arrivalCells(plan, v.id).map(key), ...plan.rob.filter((b) => b.vesselId === v.id).map(key)])
      for (const k of occupied) {
        const [bay, row, tier] = k.split(':').map(Number)
        if (isStackBase(spec, row, tier)) continue
        expect(occupied.has(key({ bay, row, tier: tier - 1 })), `${v.id} ${k}`).toBe(true)
      }
    }
  })

  it('stows heavier cells lower within a stack, for cells of one kind', () => {
    for (const v of config.vessels) {
      const stacks = new Map<string, Cell[]>()
      for (const c of arrivalCells(plan, v.id)) stacks.set(`${c.bay}:${c.row}:${c.deck}`, [...(stacks.get(`${c.bay}:${c.row}:${c.deck}`) ?? []), c])
      for (const stack of stacks.values()) {
        stack.sort((a, b) => a.tier - b.tier)
        for (let i = 1; i < stack.length; i++)
          if (stack[i].kind === stack[i - 1].kind) expect(stack[i].kg, `${v.id} bay ${stack[i].bay} row ${stack[i].row} tier ${stack[i].tier}`).toBeLessThanOrEqual(stack[i - 1].kg)
      }
    }
  })

  it('groups the boxes of one port of loading in neighbouring bays', () => {
    for (const v of config.vessels) {
      const byPol = new Map<string, Set<number>>()
      for (const c of arrivalCells(plan, v.id)) for (const pol of c.pols) byPol.set(pol, (byPol.get(pol) ?? new Set()).add(c.bay))
      // bays holding more than one port of loading: only the seams between the blocks, one per kind of cell (pair,
      // full, lone), plus under the layered stow one for the cells moved off stacks over a 40 ft ROB cell (#446), which
      // run their own block (the peak day, layered since spec #443, has 18 for 6 ports where 0.71.0's rule allowed 15)
      const bays = new Map<number, number>()
      for (const set of byPol.values()) for (const b of set) bays.set(b, (bays.get(b) ?? 0) + 1)
      const mixed = [...bays.values()].filter((n) => n > 1).length
      const kinds = arrivalStowOf(config) === 'layered' && plan.rob.some((r) => r.vesselId === v.id) ? 4 : 3
      expect(mixed, v.id).toBeLessThanOrEqual(Math.max(0, kinds * (byPol.size - 1)))
    }
  })

  it('keeps the box counts of the vessel table', () => {
    for (const v of config.vessels) expect(plan.containers.filter((c) => c.vesselId === v.id && c.flow === 'discharge')).toHaveLength(v.discharge)
  })
})

describe('fixtures keep their exact boxes', () => {
  it('sets no arrival fill, so no ROB bay appears that the fixture did not ask for', () => {
    for (const [name, config] of fixtureList) {
      expect(config.arrivalFill, name).toBeUndefined()
      if (!config.robBayFraction) expect(planCargo(config, config.seed).rob, name).toEqual([])
    }
  })
})

describe('normal scenarios arrive 60 to 80 % full', () => {
  const fill = (config: ScenarioConfig) => {
    const plan = planCargo(config, config.seed)
    return config.vessels.map((v) => {
      const cells = new Set([...arrivalCells(plan, v.id).map(key), ...plan.rob.filter((b) => b.vesselId === v.id).map(key)])
      return { id: v.id, share: cells.size / cellCapacity(vesselClass(v.sizeClass)) }
    })
  }

  // #165: a large call keeps a share of the hull free for its load side, so its ship can arrive emptier; the boxes for later
  // ports shrink to make that room instead of overflowing.
  const keepsRoomToLoad = (config: ScenarioConfig, id: string) => {
    const v = config.vessels.find((x) => x.id === id)!
    const reserved = v.load + v.transshipment + (v.empties ?? []).reduce((n, e) => n + e.count, 0)
    return layeredRobCellsPerBay(config, v, reserved) < layeredRobCellsPerBay(config, v, 0)
  }
  it.each(presetList)('%s', (_name, config) => {
    expect(config.arrivalFill).toBe(NORMAL_ARRIVAL_FILL)
    for (const { id, share } of fill(config)) {
      expect(share, id).toBeGreaterThanOrEqual(keepsRoomToLoad(config, id) ? 0.4 : 0.6)
      expect(share, id).toBeLessThanOrEqual(0.8)
    }
  })

  it('at full-size calls (movesScale 1) the fill is as high as the load side leaves room for (never above 80 %)', () => {
    const base = presets['TTI Algeciras baseline']()
    for (const sizeClass of ['feeder', 'feedermax', 'panamax', 'neo-panamax', 'ulcv'] as const) {
      const vessels = generateVessels({ count: 2, startS: 0, intervalS: 3600, jitterS: 0, seed: 3, sizeMix: { [sizeClass]: 1 }, flowMix: { import: 8, export: 7, transshipment: 85 } })
      for (const { id, share } of fill({ ...base, vessels })) {
        expect(share, `${sizeClass} ${id}`).toBeGreaterThanOrEqual(0.3)
        expect(share, `${sizeClass} ${id}`).toBeLessThanOrEqual(0.8)
      }
    }
  })
})

describe('arrival fill sizing', () => {
  const cargo = presets['Small automated']().cargo
  it('adds no ROB bay without a target or when the call already fills the ship', () => {
    expect(arrivalRobBayCount({ cargo }, { sizeClass: 'feeder', discharge: 10 }, 5)).toBe(0)
    expect(arrivalRobBayCount({ cargo, arrivalFill: 0.7 }, { sizeClass: 'feeder', discharge: 1200 }, 0)).toBe(0)
  })
  it('never takes the room the load side needs, nor the last working bay', () => {
    const n = arrivalRobBayCount({ cargo, arrivalFill: 0.9 }, { sizeClass: 'feeder', discharge: 150 }, 150)
    expect(n).toBeGreaterThan(0)
    expect(n).toBeLessThan(vesselClass('feeder').bays)
  })
  it('validates the target', () => {
    expect(validateRob({ arrivalFill: 0.7 })).toEqual([])
    expect(validateRob({ arrivalFill: 1 })).toHaveLength(1)
    expect(validateRob({ arrivalFill: 0 })).toHaveLength(1)
  })
})

/**
 * Level stows (#164): within a bay section (hold or deck) the occupied stacks of an arriving vessel reach about the
 * same height. Heights are compared as the top tier of each stack, so an outer hold stack that the hull profile starts
 * higher (a physically shorter row) does not count as low.
 */
describe('level arrival stows', () => {
  type Placed = { bay: number; row: number; tier: number; deck: boolean }
  /** Top tier of each occupied stack, by bay section (`bay:deck`). */
  const topsBySection = (cells: readonly Placed[]) => {
    const tops = new Map<string, Map<number, number>>()
    for (const c of cells) {
      const section = `${c.bay}:${c.deck}`
      const rows = tops.get(section) ?? new Map<number, number>()
      rows.set(c.row, Math.max(rows.get(c.row) ?? 0, c.tier + 1))
      tops.set(section, rows)
    }
    return tops
  }
  /** The largest difference in top tier between occupied stacks of one bay section, over every section. */
  const worstSpread = (cells: readonly Placed[]) => {
    let worst = { spread: 0, section: '' }
    for (const [section, rows] of topsBySection(cells)) {
      const spread = Math.max(...rows.values()) - Math.min(...rows.values())
      if (spread > worst.spread) worst = { spread, section }
    }
    return worst
  }
  const check = (config: ScenarioConfig) => {
    const plan = planCargo(config, config.seed)
    for (const v of config.vessels) {
      const discharge = worstSpread(arrivalCells(plan, v.id))
      expect(discharge.spread, `${v.id} discharge, bay:deck ${discharge.section}`).toBeLessThanOrEqual(2)
      const rob = worstSpread(plan.rob.filter((b) => b.vesselId === v.id))
      expect(rob.spread, `${v.id} ROB, bay:deck ${rob.section}`).toBeLessThanOrEqual(2)
    }
  }

  it.each(all)('%s', (_name, config) => check(config))

  it.each([3, 17, 42])('generated full-size calls of every vessel class (seed %i)', (seed) => {
    const base = presets['TTI Algeciras baseline']()
    for (const sizeClass of ['feeder', 'feedermax', 'panamax', 'neo-panamax', 'ulcv'] as const) {
      const vessels = generateVessels({ count: 2, startS: 0, intervalS: 3600, jitterS: 0, seed, sizeMix: { [sizeClass]: 1 }, flowMix: { import: 8, export: 7, transshipment: 85 } })
      check({ ...base, vessels, seed })
    }
  })

  it('spreads discharge over the full width of a bay section (#439)', () => {
    // a stack left empty only stands where the hull profile lifts its floor to the level of the used stacks: the next
    // box always goes on the lowest stack of every row, so an empty row lower than that would have been used first
    for (const [name, config] of presetList) {
      const plan = planCargo(config, config.seed)
      for (const v of config.vessels) {
        const spec = vesselClass(v.sizeClass)
        const cells = arrivalCells(plan, v.id)
        // the floor is the hull's, or the top of the stack's layered ROB (#446)
        const floors = robStackFloors(spec, plan.rob.filter((b) => b.vesselId === v.id))
        for (const [section, rows] of topsBySection(cells)) {
          const deck = section.endsWith('true')
          const bay = Number(section.split(':')[0])
          const top = deck ? spec.holdTiers + spec.deckTiers : spec.holdTiers
          const lowestTop = Math.min(...rows.values())
          for (let row = 0; row < spec.rows; row++) {
            const base = floors(bay, row, deck).tier
            if (base < top && !rows.has(row)) expect(base, `${name} ${v.id} ${section} empty row ${row}`).toBeGreaterThanOrEqual(lowestTop - 1)
          }
        }
      }
    }
  })

  it('gives every discharge bay a share within 0.4 to 2.5 times the mean (#439)', () => {
    for (const [name, config] of presetList) {
      const plan = planCargo(config, config.seed)
      for (const v of config.vessels) {
        const perBay = new Map<number, number>()
        for (const c of arrivalCells(plan, v.id)) perBay.set(c.bay, (perBay.get(c.bay) ?? 0) + 1)
        const counts = [...perBay.values()]
        const mean = counts.reduce((a, b) => a + b, 0) / Math.max(1, counts.length)
        if (mean < 10) continue // rounding dominates small calls
        for (const [bay, n] of perBay) {
          expect(n, `${name} ${v.id} bay ${bay} (mean ${mean.toFixed(1)})`).toBeGreaterThanOrEqual(0.4 * mean)
          expect(n, `${name} ${v.id} bay ${bay} (mean ${mean.toFixed(1)})`).toBeLessThanOrEqual(2.5 * mean)
        }
      }
    }
  })
})
