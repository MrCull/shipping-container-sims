/**
 * #446: layered arrival stow. Every bay's hold carries later-port (ROB) boxes at the bottom, this port's discharge on
 * top, and the load goes on top of the ROB. Seams: `planCargo`, `validateScenario`, `robStackFloors`.
 */
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createSimulation, restoreSimulation, type Simulation } from '../engine'
import { layeredRobCellsPerBay, type RobBox } from '../scenario/robBays'
import { planCargo, type CargoPlan } from '../scenario/bayPlan'
import { presets, SMALL_PRESET_NAME } from '../terminals/presets'

/** sha256 (16 hex) of the Small preset's rob-bays plan (load stowage `grouped`) at seed 7. Pinned at 0.72.0; it equals the 0.71.0 plan hash (the same plan computed at 5be339e, ENGINE_VERSION 0.71.0). */
const ROB_BAYS_HASH = '3336a6761729a187'
import { fixtures } from '../scenario/fixtures'
import { robStackFloors } from '../scenario/stackFloors'
import { validateScenario } from '../scenario/validate'
import type { ArrivalStow, ScenarioConfig } from '../scenario/types'
import { cellCapacity, vesselClass } from '../scenario/vesselClasses'

const withStow = (config: ScenarioConfig, arrivalStow: ArrivalStow, extra: Partial<ScenarioConfig> = {}): ScenarioConfig => ({
  ...config,
  ...extra,
  vesselPlanning: { ...config.vesselPlanning, arrivalStow },
})

const preset = presets['TTI Algeciras baseline']()
/** Vessels whose ROB the per-bay room cap holds below the arrival fill (the baseline's V004). */
const CAPPED = ['V004']

/** Vessels each preset's load-room cap holds below 60 % arrival fill under layered. */
const CAPPED_BY_PRESET: Record<string, string[]> = { 'TTI Algeciras baseline': CAPPED, 'TTI Algeciras 2028, normal day': CAPPED }

/** Arrival fill of one vessel of a plan: discharge cells plus ROB cells over every cell of the hull. */
function arrivalFillOfPlan(plan: CargoPlan, vesselId: string, sizeClass: ScenarioConfig['vessels'][number]['sizeClass']): number {
  const cells = new Set([
    ...plan.slots.filter((s) => s.vesselId === vesselId && s.purpose === 'discharge').map((s) => `${s.bay}:${s.row}:${s.tier}`),
    ...plan.rob.filter((b) => b.vesselId === vesselId).map((b) => `${b.bay}:${b.row}:${b.tier}`),
  ])
  return cells.size / cellCapacity(vesselClass(sizeClass))
}

/** Worked bays of a vessel: bays with a discharge or load slot in the hold. */
const workedHoldBays = (plan: CargoPlan, vesselId: string) => new Set(plan.slots.filter((s) => s.vesselId === vesselId && !s.deck).map((s) => s.bay))

describe('layered arrival stow (#446)', () => {
  it('validator: robBayFraction above 0 with layered names rob-bays', () => {
    const { errors } = validateScenario(withStow(preset, 'layered', { robBayFraction: 0.2 }))
    expect(errors.map((e) => String(e.params?.detail)).join('\n')).toMatch(/arrivalStow: 'rob-bays'/)
    expect(validateScenario(withStow(preset, 'rob-bays', { robBayFraction: 0.2 })).errors).toEqual([])
  })

  it.each(['tier-first', 'grouped', 'round-robin'] as const)('every worked bay has hold ROB, level, never on deck, nothing at or below it (%s)', (rule) => {
    const config = withStow({ ...preset, vesselPlanning: { ...preset.vesselPlanning, loadStowage: rule } }, 'layered')
    const plan = planCargo(config, config.seed)
    expect(Object.keys(plan.robBays)).toEqual([])
    for (const v of config.vessels) {
      const spec = vesselClass(v.sizeClass)
      const rob = plan.rob.filter((b) => b.vesselId === v.id)
      const robTops = new Map<number, number>()
      for (const b of rob) {
        if (b.deck) expect(plan.slots.some((s) => s.vesselId === v.id && s.bay === b.bay && !s.deck), b.slotId).toBe(false)
        else robTops.set(b.bay, Math.max(robTops.get(b.bay) ?? 0, b.tier + 1))
      }
      for (const bay of workedHoldBays(plan, v.id)) expect(robTops.has(bay), `${v.id} bay ${bay}`).toBe(true)
      // the hold ROB top is the same tier in every bay; within one tier only where the load-room cap applies (spec #443)
      const tops = [...robTops.values()]
      expect(Math.max(...tops) - Math.min(...tops), v.id).toBeLessThanOrEqual(CAPPED.includes(v.id) ? 1 : 0)
      // nothing booked or stowed at or below a ROB box of its stack
      const floors = robStackFloors(spec, rob)
      for (const s of plan.slots.filter((x) => x.vesselId === v.id))
        expect(s.tier, s.id).toBeGreaterThanOrEqual(floors(s.bay, s.row, s.deck).tier)
      // arrival fill: discharge cells plus ROB cells over every cell of the hull
      const cells = new Set([
        ...plan.slots.filter((s) => s.vesselId === v.id && s.purpose === 'discharge').map((s) => `${s.bay}:${s.row}:${s.tier}`),
        ...rob.map((b) => `${b.bay}:${b.row}:${b.tier}`),
      ])
      const fill = cells.size / cellCapacity(spec)
      // capped: the bays keep room for the call's own cells (+10 %), so the vessel arrives emptier, never overfilled
      if (!CAPPED.includes(v.id)) expect(fill, v.id).toBeGreaterThanOrEqual(0.6)
      expect(fill, v.id).toBeLessThanOrEqual(0.8)
    }
  })

  it.each(['tier-first', 'grouped', 'round-robin'] as const)('TT-R07 holds from the ROB up, for the discharge and for the load (%s)', (rule) => {
    const config = withStow({ ...preset, vesselPlanning: { ...preset.vesselPlanning, loadStowage: rule } }, 'layered')
    const plan = planCargo(config, config.seed)
    for (const side of ['discharge', 'load'] as const) {
      // per stack: cell kind by tier (ROB, then this side's slots)
      const stacks = new Map<string, Map<number, string[]>>()
      const put = (vesselId: string, bay: number, row: number, deck: boolean, tier: number, half: string | null) => {
        const k = `${vesselId}:${bay}:${row}:${deck}`
        const s = stacks.get(k) ?? new Map<number, string[]>()
        s.set(tier, [...(s.get(tier) ?? []), String(half)])
        stacks.set(k, s)
      }
      for (const b of plan.rob) put(b.vesselId, b.bay, b.row, b.deck, b.tier, b.half)
      for (const s of plan.slots) {
        const isLoad = s.purpose !== 'discharge' || s.loadPurpose !== undefined
        if (side === 'discharge' ? s.purpose === 'discharge' : isLoad) put(s.vesselId, s.bay, s.row, s.deck, s.tier, s.half)
      }
      for (const [k, s] of stacks) {
        let seenFull = false
        let seenLone = false
        for (const tier of [...s.keys()].sort((a, b) => a - b)) {
          const halves = s.get(tier) as string[]
          const kind = halves[0] === 'null' ? 'full' : halves.length === 2 ? 'pair' : 'lone'
          if (kind !== 'full') expect(seenFull, `${side} 20 on a 40 in ${k} tier ${tier}`).toBe(false)
          if (kind === 'full') expect(seenLone, `${side} 40 on a lone 20 in ${k} tier ${tier}`).toBe(false)
          seenFull ||= kind === 'full'
          seenLone ||= kind === 'lone'
        }
      }
    }
  })

  it('a small call (peak day at moves scale 0.1) still arrives 60 to 80 % full, deck ROB only over unworked holds', () => {
    const small = withStow(presets['TTI Algeciras, peak day']({ movesScale: 0.1 }), 'layered')
    const plan = planCargo(small, small.seed)
    for (const v of small.vessels) {
      const spec = vesselClass(v.sizeClass)
      const rob = plan.rob.filter((b) => b.vesselId === v.id)
      const holdWorked = workedHoldBays(plan, v.id)
      for (const b of rob) if (b.deck) expect(holdWorked.has(b.bay), b.slotId).toBe(false)
      const cells = new Set([
        ...plan.slots.filter((s) => s.vesselId === v.id && s.purpose === 'discharge').map((s) => `${s.bay}:${s.row}:${s.tier}`),
        ...rob.map((b) => `${b.bay}:${b.row}:${b.tier}`),
      ])
      const fill = cells.size / cellCapacity(spec)
      // capped: the bays keep room for the call's own cells (+10 %), so the vessel arrives emptier, never overfilled
      if (!CAPPED.includes(v.id)) expect(fill, v.id).toBeGreaterThanOrEqual(0.6)
      expect(fill, v.id).toBeLessThanOrEqual(0.8)
    }
  })

  // every preset under layered, each planned once; the vessels the per-bay load-room cap holds below 60 %
  // are named (spec #443: "except a vessel whose load-room cap applies, which must be capped")
  it.each(Object.keys(presets))('%s arrives 60 to 80 percent full under layered, except its capped vessels', (name) => {
    const config = withStow(presets[name](), 'layered') // every preset ships layered (the peak day since the owner's #443 decision)
    const plan = planCargo(config, config.seed)
    const low: string[] = []
    for (const v of config.vessels) {
      const fill = arrivalFillOfPlan(plan, v.id, v.sizeClass)
      expect(fill, `${name} ${v.id}`).toBeLessThanOrEqual(0.8)
      if (fill < 0.6) low.push(v.id)
    }
    expect(low).toEqual(CAPPED_BY_PRESET[name] ?? [])
    // a capped vessel is held by the cap: its ROB per bay is below the uncapped share of its target
    for (const id of low) {
      const v = config.vessels.find((x) => x.id === id)!
      const reserved = v.load + v.transshipment + (v.empties ?? []).reduce((n, e) => n + e.count, 0)
      const uncapped = layeredRobCellsPerBay(config, v, 0)
      expect(layeredRobCellsPerBay(config, v, reserved), id).toBeLessThan(uncapped)
    }
  })

  it('fixtures without arrivalFill plan identically under layered and rob-bays', () => {
    for (const [name, config] of Object.entries(fixtures)) {
      if (config.arrivalFill !== undefined || (config.robBayFraction ?? 0) > 0) continue
      expect(planCargo(withStow(config, 'layered'), config.seed), name).toEqual(planCargo(withStow(config, 'rob-bays'), config.seed))
    }
  })

  it('rob-bays plans as 0.71.0 (pinned hash)', () => {
    const small = withStow(presets[SMALL_PRESET_NAME](), 'rob-bays')
    // the 0.71.0 load stowage too (`grouped`; the default is `tier-first` since #448)
    small.vesselPlanning = { ...small.vesselPlanning, loadStowage: 'grouped' }
    const plan = planCargo(small, 7)
    const text = JSON.stringify([plan.slots, plan.containers.map((x) => [x.id, x.slotId, x.flow]), plan.robBays, plan.rob.map((b) => b.slotId)])
    // pinned at the default flip (0.72.0); the rob-bays code path is unchanged since 0.71.0, whose slots and containers
    // the round-robin pin in load-booking-grouped.test.ts still matches under rob-bays
    expect(createHash('sha256').update(text).digest('hex').slice(0, 16)).toBe(ROB_BAYS_HASH)
  })
})

type SimState = ReturnType<Simulation['snapshot']>['state']

/** Messages of one invariant after `tamper` edits a snapshot of the Small preset (layered) at its first berth. */
function tampered(id: string, tamper: (state: SimState) => void): string[] {
  const sim = createSimulation(presets[SMALL_PRESET_NAME]({ movesScale: 0.1 }))
  sim.runUntil({ eventType: 'BerthAllocated' })
  const snap = sim.snapshot()
  tamper(snap.state)
  const restored = restoreSimulation(snap, {}, { invariants: { failFast: false } })
  restored.runUntil({ maxEvents: 5 })
  return restored.invariantReport().violations.filter((v) => v.invariant === id).map((v) => v.message)
}

describe('layered ROB invariants (#446)', () => {
  it('rob.no-deck-over-opened-hatch fires on deck ROB over a hatch the call opens, and is quiet on the plan', () => {
    let forced = false
    const msgs = tampered('rob.no-deck-over-opened-hatch', (state) => {
      // a small call: every hold is full of ROB and the deck carries ROB; force one of those hatches open
      const deckRob = Object.values(state.vessels).flatMap((v) => (v.robBoxes ?? []).filter((b) => b.deck))
      const panel = Object.values(state.hatchPanels).find((p) => deckRob.some((b) => b.vesselId === p.vesselId && b.bay === p.bay && b.row >= p.rowFrom && b.row < p.rowTo))
      if (!panel) return
      panel.opens = true
      forced = true
    })
    expect(forced, 'a hatch panel under deck ROB').toBe(true)
    expect(msgs.length).toBeGreaterThan(0)
    expect(tampered('rob.no-deck-over-opened-hatch', () => {})).toEqual([])
  })

  it('rob.floor fires on a slot at or below a ROB box of its stack, and is quiet on the plan', () => {
    let slotId = ''
    const msgs = tampered('rob.floor', (state) => {
      const slot = Object.values(state.vesselSlots)[0]
      if (!slot) return
      const vessel = state.vessels[slot.vesselId]
      ;(vessel.robBoxes ??= []).push({ ...(vessel.robBoxes[0] as RobBox), bay: slot.bay, row: slot.row, tier: slot.tier, deck: slot.deck, slotId: 'FORCED' })
      slotId = slot.id
    })
    expect(slotId).not.toBe('')
    expect(msgs.some((m) => m.includes(slotId))).toBe(true)
    expect(tampered('rob.floor', () => {})).toEqual([])
  })
})
