/* eslint-disable no-restricted-imports -- unit test of engine internals (block room and the plug rules have no public seam) */
/**
 * #565: reefer racks at the truck end of the TTI blocks: where they stand, that reefers and only reefers stand beside them, that
 * the blocks end in line, and the three ways a first version jammed or left the yard half empty.
 */
import { describe, expect, it } from 'vitest'
import { bayZ, blockCells, blockSpecs, candidateSlots, createSimulation, facesQuay, firstRackBay, rackZs, RACK_GAP_M, REEFER_MAX_TIERS, reserveFields, stacksEndZ, STALL_LENGTH_M, transferStallZ, type YardStacks } from '../engine'
import { fillFor, fitsRacks, hasPlug } from '../engine/yardLayout'
import { INVARIANTS } from '../engine/invariants'
import { blockRoom } from '../engine/subsystems/shc'
import type { EngineContext } from '../engine/context'
import type { SimState } from '../engine/state'
import { withYard } from '../scenario/builder'
import { fixtures } from '../scenario/fixtures'
import { PEAK_DAY_PRESET_NAME, presets, TTI_PRESET_NAME } from '../terminals/presets'
import type { ScenarioConfig } from '../scenario/types'
import { validateScenario } from '../scenario/validate'

const tti = presets[TTI_PRESET_NAME]()
const specs = blockSpecs(tti)
const byId = Object.fromEntries(specs.map((b) => [b.id, b]))

/** A small terminal with one block of 8 bays and one rack; a third of its boxes are reefers. */
const small = (): ScenarioConfig => {
  const c: ScenarioConfig = structuredClone(fixtures['reefer-powered-rows'])
  Object.assign(c.yard!.blocks[0], { poweredRows: undefined, reeferRacks: 1, bays: 12 })
  return c
}

const stacks = (size: '20' | '40', reefer: boolean, heights?: number[], spans?: number[]): YardStacks => {
  const b = byId.B01
  const n = b.bays * b.rows
  return { blockId: b.id, bays: b.bays, rows: b.rows, tiers: b.tiers, size, blockX: b.x, firstBayZ: b.firstBayZ, wtpX: b.x, wtpZ: b.wtpZ, heights: heights ?? new Array(n).fill(0), topVessels: new Array(n).fill(null), stackSpans: spans ?? new Array(n).fill(0), reeferRacks: b.reeferRacks, ...(reefer ? { reefer: true } : {}) }
}

describe('the racks of the TTI presets', () => {
  it('are 24, three in B07 to B10 and one elsewhere, with 1,536 forty-foot places', () => {
    for (const name of [TTI_PRESET_NAME, PEAK_DAY_PRESET_NAME]) {
      const blocks = blockSpecs(presets[name]())
      expect(blocks.map((b) => b.reeferRacks)).toEqual([1, 1, 1, 1, 1, 1, 3, 3, 3, 3, 1, 1, 1, 1, 1, 1])
      const places = blocks.reduce((n, b) => n + ((b.bays - firstRackBay(b) + 1) / 2) * b.rows * REEFER_MAX_TIERS, 0)
      expect(places).toBe(1536)
    }
  })

  it('leave all blocks ending at the same distance from the quay, with the trucks behind them', () => {
    expect(new Set(specs.map((b) => stacksEndZ(b).toFixed(3))).size).toBe(1)
    for (const b of specs) expect(transferStallZ(b) - STALL_LENGTH_M / 2).toBeGreaterThan(stacksEndZ(b))
  })

  it('stand in a gap of their own between two 40 ft bays', () => {
    const b = byId.B08
    expect(rackZs(b)).toHaveLength(3)
    for (const z of rackZs(b)) {
      const nearest = Math.min(...Array.from({ length: b.bays }, (_, i) => Math.abs(bayZ(b, i + 1) - z)))
      expect(nearest).toBeCloseTo((6.7 + RACK_GAP_M) / 2, 5)
    }
    // each unit faces its own rack
    for (let bay = firstRackBay(b); bay <= b.bays; bay++) {
      const rack = rackZs(b).sort((p, q) => Math.abs(p - bayZ(b, bay)) - Math.abs(q - bayZ(b, bay)))[0]
      expect(facesQuay(b, bay)).toBe(rack < bayZ(b, bay))
    }
  })

  it('keep a tenth of each part of a block free, in pairs in line with the racks', () => {
    for (const b of [byId.B01, byId.B08]) {
      const first = firstRackBay(b)
      const kept = b.reserved.flatMap((r, i) => (r ? [Math.floor(i / b.rows) + 1] : []))
      const beside = kept.filter((bay) => bay >= first)
      expect(beside.length).toBeGreaterThan(0)
      expect(beside.length / ((b.bays - first + 1) * b.rows)).toBeLessThan(0.2)
      expect(beside.filter((bay) => (bay - first) % 2 === 0).length).toBe(beside.length / 2)
    }
  })
})

describe('where a box may stand', () => {
  it('beside a rack only a reefer, in line and at most four high; a reefer nowhere else', () => {
    const b = byId.B01
    const first = firstRackBay(b)
    expect(first).toBe(42)
    expect(new Set(candidateSlots(stacks('40', true)).map((c) => c.bay))).toEqual(new Set([42, 44]))
    expect(new Set(candidateSlots(stacks('20', true)).map((c) => c.bay))).toEqual(new Set([42, 43, 44, 45]))
    expect(Math.max(...candidateSlots(stacks('40', false)).map((c) => c.bay))).toBe(40)
    expect(Math.max(...candidateSlots(stacks('20', false)).map((c) => c.bay))).toBe(41)
    const high = new Array(b.bays * b.rows).fill(REEFER_MAX_TIERS)
    expect(candidateSlots(stacks('20', true, high, new Array(high.length).fill(1)))).toEqual([])
    expect(fitsRacks(b, 41, 2, false)).toBe(false)
    expect(fitsRacks(b, 43, 2, true)).toBe(false)
    expect(hasPlug(b, 41, 1)).toBe(false)
  })

  it('is checked while a scenario runs', () => {
    const check = (move: (s: SimState) => void): string[] => {
      const sim = createSimulation(small())
      sim.runUntil()
      const state = sim.snapshot().state as SimState
      move(state)
      return INVARIANTS.find((i) => i.id === 'yard.reefer-powered')!.check(state, small())
    }
    expect(check(() => undefined)).toEqual([])
    const firstOf = (s: SimState, reefer: boolean) => Object.values(s.yardSlots).find((x) => x.containerId && !!s.containers[x.containerId].reefer === reefer)!
    expect(check((s) => void (firstOf(s, true).bay = 1)).join()).toMatch(/does not stand in line beside a rack/)
    expect(check((s) => void Object.assign(firstOf(s, false), { bay: 9 })).join()).toMatch(/is no reefer/)
  })
})

describe('the ways it jammed', () => {
  const contextOf = (config: ScenarioConfig, state: SimState) => ({ config, state }) as unknown as EngineContext

  it('a block whose reefer stacks all hold 40 ft boxes has room for 40 ft reefers, none for 20 ft ones', () => {
    const sim = createSimulation(tti)
    const state = sim.snapshot().state as SimState
    const y = state.yardBlocks.B01
    for (const s of Object.values(state.yardSlots)) if (s.blockId === 'B01' && s.bay >= 42) delete state.yardSlots[s.id]
    for (let bay = 42; bay <= 45; bay++) for (let row = 1; row <= 8; row++) y.heights[(bay - 1) * 8 + row - 1] = 1
    const box = state.containers[Object.keys(state.containers)[0]]
    for (const bay of [42, 44]) for (let row = 1; row <= 8; row++) {
      const id = `B01:${bay}-${row}-1`
      state.yardSlots[id] = { id, blockId: 'B01', bay, row, tier: 1, span: 2, containerId: box.id }
    }
    const fresh = JSON.parse(JSON.stringify(state)) as SimState // drops the index of the old stacks
    const ctx = contextOf(tti, fresh)
    expect(blockRoom(ctx, 'B01', { size: '20', reefer: true })).toBeLessThanOrEqual(0)
    expect(blockRoom(ctx, 'B01', { size: '40', reefer: true })).toBeGreaterThan(0)
  })

  it('counts only the places a box could take, or the blocks with three racks look empty and get every truck', () => {
    const b = byId.B07
    const split = (firstRackBay(b) - 1) * b.rows
    const block = { ...b, heights: Array.from({ length: b.bays * b.rows }, (_, i) => (i < split ? b.tiers : 1)) }
    expect(fillFor(block, false)).toBe(1)
    expect(fillFor(block, true)).toBe(1 / REEFER_MAX_TIERS)
    expect(fillFor({ ...block, reeferRacks: 0 }, false)).toBeCloseTo((split * b.tiers + 12 * b.rows) / (b.bays * b.rows * b.tiers))
  })

  it('the peak day starts as full as its preset asks, no box left out and none beside a rack that is no reefer', () => {
    const config = presets[PEAK_DAY_PRESET_NAME]()
    const sim = createSimulation(config)
    const state = sim.snapshot().state as SimState
    const cells = Object.values(state.yardSlots).reduce((n, s) => n + s.span, 0)
    const places = blockSpecs(config).reduce((n, b) => n + blockCells(b), 0)
    expect(places).toBe(27872)
    expect((100 * cells) / places).toBeGreaterThan(config.yardStart!.targetPct! * 0.89)
    expect(INVARIANTS.find((i) => i.id === 'yard.reefer-powered')!.check(state, config)).toEqual([])
    const reefers = Object.values(state.yardSlots).filter((s) => state.containers[s.containerId!].reefer)
    expect(reefers.length).toBeGreaterThan(300)
  })

  it('a small terminal with one rack runs to its end', () => {
    const sim = createSimulation(small())
    sim.runUntil()
    expect(sim.firstError).toBeNull()
    expect(Object.values((sim.snapshot().state as SimState).yardSlots).filter((s) => s.bay >= 9).length).toBeGreaterThan(0)
    expect(reserveFields(blockSpecs(small())[0])).toEqual({})
  })
})

describe('setting it up', () => {
  const errors = (c: ScenarioConfig) => validateScenario(c).errors.map((e) => e.key)

  it('keeps the racks when the bays or the number of blocks change, and refuses too few bays', () => {
    const setup = (bays: number, n: number) => withYard(tti, { blocks: tti.yard!.blocks.slice(0, n).map((b) => ({ bays, tiers: b.tiers!, wtpPads: b.wtpPads, transferStalls: 5 })), asc: tti.kinematics.asc! })
    expect(setup(30, 9).yard!.blocks.map((b) => b.reeferRacks)).toEqual([1, 1, 1, 1, 1, 1, 3, 3, 3])
    expect(errors(setup(30, 9))).toEqual([])
    expect(errors(setup(10, 9))).toContain('setup.check.reeferRacks')
  })

  it('takes racks or powered rows, not both', () => {
    const both = small()
    both.yard!.blocks[0].poweredRows = [1]
    expect(errors(both)).toContain('setup.check.racksAndRows')
    expect(errors(small())).toEqual([])
  })
})
