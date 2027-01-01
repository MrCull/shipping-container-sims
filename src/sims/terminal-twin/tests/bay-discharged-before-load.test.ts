/**
 * Spec #443 (#444): the `bay.discharged-before-load` invariant. No load move lands in a bay (deck or hold) while that bay
 * still has a discharge box aboard, whichever STS works it. Tampered snapshots through the headless engine, as in
 * `stowage-cell-free.test.ts`; the clean runs of every fixture are the golden tests (the invariant is in `INVARIANTS`).
 */
import { describe, expect, it } from 'vitest'
import { createSimulation, INVARIANTS, restoreSimulation, type Simulation } from '../engine'
import { fixtures } from '../scenario/fixtures'
import { presets } from '../terminals/presets'

/** Moves scale of the preset sweep: small, so every preset runs to the end in seconds. */
const PRESET_SCALE = 0.02

type SimState = ReturnType<Simulation['snapshot']>['state']
type Slot = SimState['vesselSlots'][string]
const ID = 'bay.discharged-before-load'

function tamperedMessages(tamper: (state: SimState) => void, fixture = 'vessel-ordering-pod-weight'): string[] {
  const sim = createSimulation(fixtures[fixture])
  sim.runUntil({ eventType: 'BerthAllocated' })
  const snap = sim.snapshot()
  tamper(snap.state)
  const restored = restoreSimulation(snap, {}, { invariants: { failFast: false } })
  restored.runUntil({ maxEvents: 5 })
  return restored.invariantReport().violations.filter((v) => v.invariant === ID).map((v) => v.message)
    .filter((m, i, all) => all.indexOf(m) === i) // the same breach is reported again on every later event
}

/** A cell no box stands in (so `stowage.cell-free` stays quiet and only the bay rule can fire). */
function emptyCell(slots: Slot[], s: Slot): boolean {
  return !slots.some((o) => o.containerId && o.vesselId === s.vesselId && o.bay === s.bay && o.row === s.row && o.tier === s.tier && o.deck === s.deck)
}

describe('bay.discharged-before-load invariant', () => {
  it('is registered, scoped, and reads vessel and container', () => {
    const inv = INVARIANTS.find((i) => i.id === ID)
    expect(inv).toBeDefined()
    expect(inv!.reads).toEqual(['vessel', 'container'])
    expect(inv!.scoped).toBe(true)
  })

  it('fires when a load box lands in a bay that still has a discharge box aboard (another crane, or the hatch-off order)', () => {
    let hit: { load: string; slot: string; held: string; bay: number; vessel: string } | null = null
    const msgs = tamperedMessages((state) => {
      const slots = Object.values(state.vesselSlots)
      // a booked load slot in a bay with a discharge box, in a free cell: legal for every other invariant, early only for this one
      const discharging = slots.filter((s) => s.purpose === 'discharge' && s.containerId !== null)
      const load = slots.find((s) => s.purpose === 'load' && s.plannedContainerId != null && s.containerId === null && emptyCell(slots, s) &&
        discharging.some((d) => d.vesselId === s.vesselId && d.bay === s.bay))
      const held = load && discharging.find((d) => d.vesselId === load.vesselId && d.bay === load.bay)
      if (!load || !held) return
      load.containerId = load.plannedContainerId as string
      hit = { load: load.containerId, slot: load.id, held: held.containerId as string, bay: held.bay, vessel: held.vesselId }
    })
    expect(hit, 'a bay with a discharge box and a free booked load cell').not.toBeNull()
    expect(msgs.length).toBeGreaterThan(0)
    const msg = msgs.find((m) => m.includes(hit!.load))
    expect(msg).toBeDefined()
    expect(msg).toContain(hit!.vessel)
    expect(msg).toContain(hit!.slot)
    expect(msg).toContain(`bay ${hit!.bay}`)
  })

  it('a load into a bay with no discharge box left gets no violation', () => {
    let filled = false
    const msgs = tamperedMessages((state) => {
      const slots = Object.values(state.vesselSlots)
      const discharging = new Set(slots.filter((s) => s.purpose === 'discharge' && s.containerId).map((s) => `${s.vesselId}:${s.bay}`))
      const load = slots.find((s) => s.purpose === 'load' && s.plannedContainerId != null && s.containerId === null && !discharging.has(`${s.vesselId}:${s.bay}`) && emptyCell(slots, s))
      if (!load) return
      load.containerId = load.plannedContainerId as string
      filled = true
    }, 'mixed-discharge-then-load')
    expect(filled, 'a booked load slot in a bay with no discharge').toBe(true)
    expect(msgs).toEqual([])
  })

  // Spec #443: 0 on every preset and fixture, hatches on and off. Fixtures with hatches on are the golden tests (each
  // golden pins 0 violations); here the fixtures that both discharge and load a vessel with hatches off, and every
  // preset at a small moves scale both ways, up to its first vessel departure (a whole call, inside the test budget).
  const HATCH_OFF = { hatch: { enabled: false } }
  const bothWays = Object.entries(fixtures)
    .filter(([, c]) => c.vessels.some((v) => v.discharge > 0 && v.load + v.transshipment > 0))
    .map(([name]) => name)
  it.each(bothWays)('reports none on fixture %s with hatches off', (name) => {
    const sim = createSimulation({ ...fixtures[name], ...HATCH_OFF }, {}, { invariants: { failFast: false } })
    sim.runUntil({})
    expect(sim.invariantReport().violations.filter((v) => v.invariant === ID)).toEqual([])
  })
  it.each(Object.keys(presets).flatMap((name) => [[name, 'hatches on', {}] as const, [name, 'hatches off', HATCH_OFF] as const]))(
    'reports none on preset %s (%s) up to its first vessel departure, at a small moves scale',
    (name, _label, patch) => {
      const config = { ...presets[name]({ movesScale: PRESET_SCALE }), ...patch }
      // this rule reads ships only: at a very large terminal a full yard, its trucks and its trains make the run a minute, not seconds
      if (config.yard!.blocks.length > 30) {
        config.yardStart = { ...config.yardStart!, targetPct: 5 }
        config.subsystems = { ...config.subsystems, landside: 'off' }
        delete config.rail
      }
      const sim = createSimulation(config, {}, { invariants: { failFast: false } })
      sim.runUntil({ eventType: 'VesselDeparted' })
      expect(sim.invariantReport().violations.filter((v) => v.invariant === ID)).toEqual([])
    },
  )

  it.each([
    ['hatches on', {}],
    ['hatches off', { hatch: { enabled: false } }],
  ])('a clean two-crane run reports none (%s)', (_label, patch) => {
    const sim = createSimulation({ ...fixtures['crane-split-4sts'], ...patch })
    sim.runUntil({ maxEvents: 400_000 })
    expect(sim.invariantReport().violations.filter((v) => v.invariant === ID)).toEqual([])
  })
})
