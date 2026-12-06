/**
 * #448 (spec #443 stories 17 to 22): `tier-first` load stowage, read at the bay-plan generator seam (`planCargo`) and
 * at the single-booking seam (`bookLoadCell`, a late export). Each bay's load fills the hold lowest tier first across
 * every row, then the deck; inside that order twin 20s below 40s, later PODs and heavier boxes lower; empties on top.
 */
import { describe, expect, it } from 'vitest'
import { runCli } from '../cli/runCli'
import { loadPurposeOf, planCargo, type CargoPlan } from '../scenario/bayPlan'
import {
  bookLoadCell,
  DEFAULT_LOAD_STOWAGE,
  LOAD_STOWAGES,
  loadFreeCellsOf,
  loadStowageOf,
  stackAccepts,
  type BookedSlotView,
  type CellKind,
  type StackState,
} from '../scenario/loadBooking'
import { ScenarioBuilder } from '../scenario/builder'
import { DEFAULT_PORT_ROTATION, grossKgOf } from '../scenario/containerProps'
import { validateScenario } from '../scenario/validate'
import { isCellUsable, stackBaseTier, vesselClass } from '../scenario/vesselClasses'
import { robStackFloors } from '../scenario/stackFloors'
import type { LoadStowage, ScenarioConfig } from '../scenario/types'

const spec = vesselClass('feeder')
const ports = DEFAULT_PORT_ROTATION.ports

function config(loadStowage?: LoadStowage): ScenarioConfig {
  const b = new ScenarioBuilder('tf', 'tier-first load stowage')
    .seed(11)
    .quay(400, { mooringS: 60, unmooringS: 60 })
    .sts('STS01', { gantryX: 60, groundPositions: 3 })
    .vesselCall('V001', {
      sizeClass: 'feeder',
      discharge: 140,
      load: 90,
      transshipment: 20,
      maxSts: 1,
      sizeMix: { '20': 1, '40': 1 },
      empties: [{ size: '40', line: 'MSC', count: 6 }],
    })
    .shcs(2)
    .block('B01', { x: 20, bays: 40, tiers: 4 })
  if (loadStowage) b.vesselPlanning({ loadStowage })
  return b.build()
}

/** One booked cell of the plan: its kind (TT-R07), POD rank, weight and whether it is an empties booking. */
interface Cell {
  vessel: string
  bay: number
  row: number
  tier: number
  deck: boolean
  kind: CellKind
  rank: number
  kg: number
  empty: boolean
}

function cellsOf(plan: CargoPlan, portList: readonly string[] = ports): Cell[] {
  const boxBySlot = new Map(plan.containers.filter((c) => c.flow === 'load').map((c) => [c.slotId, c]))
  const byCell = new Map<string, { s: (typeof plan.slots)[number]; size: string; kg: number; pod?: string }[]>()
  for (const s of plan.slots) {
    if (!loadPurposeOf(s)) continue
    const box = boxBySlot.get(s.id)
    const size = s.emptyReq ? s.emptyReq.size : box?.size
    if (!size) continue
    const k = `${s.vesselId}:${s.bay}:${s.row}:${s.tier}:${s.deck}`
    byCell.set(k, [...(byCell.get(k) ?? []), { s, size, kg: box?.props ? grossKgOf(box.props) : 0, pod: box?.props?.pod }])
  }
  const rank = (pod: string | undefined) => Math.max(0, pod ? portList.indexOf(pod) : 0)
  return [...byCell.values()].map((list) => {
    const { s } = list[0]
    const kind: CellKind = list[0].size !== '20' ? 'full' : list.length === 2 ? 'pair' : 'lone'
    return { vessel: s.vesselId, bay: s.bay, row: s.row, tier: s.tier, deck: s.deck, kind, rank: rank(list[0].pod), kg: list.reduce((n, x) => n + x.kg, 0), empty: !!s.emptyReq }
  })
}

const stacksOf = (cells: Cell[]) => {
  const m = new Map<string, Cell[]>()
  for (const c of cells) m.set(`${c.vessel}:${c.bay}:${c.row}:${c.deck}`, [...(m.get(`${c.vessel}:${c.bay}:${c.row}:${c.deck}`) ?? []), c])
  for (const list of m.values()) list.sort((a, b) => a.tier - b.tier)
  return m
}

/**
 * Tier-order breaches of a plan: a booking at a tier of its bay section while a stack of that section had its lowest
 * free cell (above its floor: hull or layered ROB) lower and TT-R07 (and the empties rule) allowed the booking there.
 */
function tierOrderBreaches(plan: CargoPlan, config: ScenarioConfig): string[] {
  const cells = cellsOf(plan)
  const stacks = stacksOf(cells)
  const out: string[] = []
  for (const v of config.vessels) {
    const vspec = vesselClass(v.sizeClass)
    const floors = robStackFloors(vspec, plan.rob.filter((b) => b.vesselId === v.id))
    const robBays = plan.robBays[v.id] ?? []
    const top = (deck: boolean) => (deck ? vspec.holdTiers + vspec.deckTiers : vspec.holdTiers)
    for (let bay = 0; bay < vspec.bays; bay++) {
      if (robBays.includes(bay)) continue
      for (const deck of [false, true]) {
        const free: { row: number; tier: number; state: StackState; empties: boolean }[] = []
        for (let row = 0; row < vspec.rows; row++) {
          const floor = floors(bay, row, deck)
          if (floor.tier >= top(deck) || !isCellUsable(vspec, row, floor.tier)) continue
          const list = stacks.get(`${v.id}:${bay}:${row}:${deck}`) ?? []
          let state: StackState | null = floor.state
          for (const c of list) state = state && stackAccepts(state, c.kind)
          const tier = floor.tier + list.length
          if (state && tier < top(deck) && isCellUsable(vspec, row, tier)) free.push({ row, tier, state, empties: list.some((c) => c.empty) })
        }
        for (const c of cells.filter((x) => x.vessel === v.id && x.bay === bay && x.deck === deck && x.kind !== 'lone'))
          for (const f of free)
            if (f.tier < c.tier && stackAccepts(f.state, c.kind) && (c.empty || !f.empties))
              out.push(`${v.id} bay ${bay} ${deck ? 'deck' : 'hold'} tier ${c.tier} over free row ${f.row} tier ${f.tier}`)
      }
    }
  }
  return out
}

describe('tier-first load stowage (bay-plan generator)', () => {
  const plan = planCargo(config(), 11)
  const cells = cellsOf(plan)

  it('is the default, listed first, and the validator and the CLI take it', () => {
    expect(DEFAULT_LOAD_STOWAGE).toBe('tier-first')
    expect(LOAD_STOWAGES).toEqual(['tier-first', 'grouped', 'round-robin'])
    expect(loadStowageOf(config())).toBe('tier-first')
    expect(validateScenario(config('tier-first')).errors).toEqual([])
    const out: string[] = []
    expect(runCli(['--fixture', 'load-1sts-10-boxes-1block', '--load-stowage', 'tier-first'], (l) => out.push(l))).toBe(0)
    expect(cells.reduce((n, c) => n + (c.kind === 'pair' ? 2 : 1), 0)).toBe(90 + 20 + 6)
  })

  it('books no cell at a tier while a lower cell of its bay section that takes it was left free', () => {
    expect(tierOrderBreaches(plan, config())).toEqual([])
  })

  // The spec (#443) expected this test to go red under `grouped`. It does not: `grouped` and `round-robin` also book a
  // section's lowest free cell first (on this config and on every preset, seed 99). What `grouped` does that
  // `tier-first` does not is lay one profile run per bay section; `tier-first` deals each bay a slice of every profile.
  it('passes under grouped too, but deals each bay more profiles than grouped does', () => {
    expect(tierOrderBreaches(planCargo(config('grouped'), 11), config('grouped'))).toEqual([])
    const profilesPerBay = (list: Cell[]) => {
      const m = new Map<number, Set<string>>()
      for (const c of list.filter((x) => !x.empty)) m.set(c.bay, (m.get(c.bay) ?? new Set()).add(`${c.rank}|${c.kind}`))
      return [...m.values()].reduce((n, x) => n + x.size, 0) / m.size
    }
    expect(profilesPerBay(cells)).toBeGreaterThan(profilesPerBay(cellsOf(planCargo(config('grouped'), 11))))
  })

  it('stacks 20s below 40s, later PODs and heavier cells lower, empties on top', () => {
    for (const list of stacksOf(cells).values()) {
      const firstForty = list.findIndex((c) => c.kind === 'full')
      if (firstForty >= 0) expect(list.slice(firstForty).every((c) => c.kind === 'full')).toBe(true)
      const firstEmpty = list.findIndex((c) => c.empty)
      if (firstEmpty >= 0) expect(list.slice(firstEmpty).every((c) => c.empty)).toBe(true)
      const laden = list.filter((c) => !c.empty)
      for (let i = 1; i < laden.length; i++) {
        const [lo, hi] = [laden[i - 1], laden[i]]
        if (lo.kind !== hi.kind) continue
        expect(hi.rank).toBeLessThanOrEqual(lo.rank)
        if (hi.rank === lo.rank && hi.kind !== 'lone') expect(hi.kg).toBeLessThanOrEqual(lo.kg)
      }
    }
  })
})

describe('tier-first late export (single booking)', () => {
  const forty = (pod: string) => ({ boxes: [{ size: '40' as const, purpose: 'load' as const }], profile: `${pod}|L|40` })
  const slot = (bay: number, row: number, tier: number, deck: boolean, profile: string): BookedSlotView => ({ bay, row, tier, deck, half: null, purpose: 'load', profile })
  const hold0 = (row: number) => stackBaseTier(spec, row, false)

  it('goes on top of the lowest stack topped by its profile', () => {
    const free = loadFreeCellsOf('feeder', [slot(2, 1, hold0(1), false, 'B|L|40'), slot(3, 2, hold0(2), false, 'A|L|40')], [], 'tier-first')
    expect(bookLoadCell(free, forty('A'))).toMatchObject({ bay: 3, row: 2, tier: hold0(2) + 1, deck: false })
  })

  it('else takes the lowest free cell: bay with the fewest bookings, hold, lowest tier, row nearest the centreline', () => {
    const slots: BookedSlotView[] = []
    for (let bay = 0; bay < spec.bays; bay++) if (bay !== 4) slots.push(slot(bay, 0, hold0(0), false, 'B|L|40'))
    const free = loadFreeCellsOf('feeder', slots, [], 'tier-first')
    const cell = bookLoadCell(free, forty('A'))!
    const centre = (spec.rows - 1) / 2
    const rows = [...Array(spec.rows).keys()].filter((r) => isCellUsable(spec, r, hold0(r)))
    const lowest = Math.min(...rows.map(hold0))
    const nearest = rows.filter((r) => hold0(r) === lowest).sort((a, b) => Math.abs(a - centre) - Math.abs(b - centre) || a - b)[0]
    expect(cell).toMatchObject({ bay: 4, deck: false, tier: lowest, row: nearest })
  })

  it('is never refused while any cell takes it', () => {
    const free = loadFreeCellsOf('feeder', [], [], 'tier-first')
    let n = 0
    while (bookLoadCell(free, forty(n % 2 ? 'A' : 'B'))) n++
    // every usable cell of every stack took a 40
    let cellsTotal = 0
    for (const deck of [false, true])
      for (let row = 0; row < spec.rows; row++)
        for (let t = stackBaseTier(spec, row, deck); t < (deck ? spec.holdTiers + spec.deckTiers : spec.holdTiers) && isCellUsable(spec, row, t); t++) cellsTotal++
    expect(n).toBe(cellsTotal * spec.bays)
  })
})

