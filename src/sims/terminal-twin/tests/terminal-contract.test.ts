/** What every terminal, version and scenario must have. A new one is covered as soon as it is in the catalogue. */
import { describe, expect, it } from 'vitest'
import { createSimulation, validateScenario } from '../engine'
import { t } from '../i18n/messages'
import { layoutSketch } from '../modules/scenarioPicker'
import { TERMINAL_CATALOGUE, versionReady } from '../terminals/catalogue'
import { loadScenery } from '../terminals/looks'
import { ownMenuArt } from '../terminals/pictures'
import { presets } from '../terminals/presets'

const scenarios = TERMINAL_CATALOGUE.flatMap((terminal) => terminal.versions.filter(versionReady).flatMap((version) => version.scenarios.map((scenario) => ({ terminal, version, scenario }))))
const duplicates = (ids: string[]): string[] => ids.filter((id, i) => ids.indexOf(id) !== i)

describe('every terminal, version and scenario', () => {
  it('has an id of its own', () => {
    expect(duplicates(TERMINAL_CATALOGUE.map((x) => x.id))).toEqual([])
    for (const terminal of TERMINAL_CATALOGUE) {
      expect(duplicates(terminal.versions.map((v) => v.id)), terminal.id).toEqual([])
      for (const version of terminal.versions) expect(duplicates(version.scenarios.map((s) => s.day)), `${terminal.id} ${version.id}`).toEqual([])
    }
    expect(duplicates(scenarios.map((s) => s.scenario.preset))).toEqual([])
  })

  describe.each(scenarios.map((s) => [s.scenario.preset, s] as const))('%s', (preset, { terminal, version, scenario }) => {
    const config = presets[preset]!({ movesScale: 0.1 })

    it('is a valid config that says where it stands', () => {
      expect(validateScenario(config).errors).toEqual([])
      expect(validateScenario(presets[preset]!()).errors).toEqual([])
      expect(config).toMatchObject({ name: preset, site: { terminalId: terminal.id, versionId: version.id, dayId: scenario.day } })
    })

    it('has texts, pictures, scenery and a plan sketch', async () => {
      for (const key of [terminal.name, terminal.place, version.label, ...Object.values(scenario.copy)]) expect(t(key), key).toBeTruthy()
      expect(ownMenuArt(preset)).not.toBeNull()
      expect((await loadScenery(config)).fogFarM).toBeGreaterThan(0)
      expect(layoutSketch(config)).not.toBeNull()
    })

    it('brings trucks and trains only where the layout has a place for them', () => {
      const { layout } = version
      const day = scenario.operating
      expect((day.landShuttles ?? 0) > 0).toBe(layout.truckArea !== undefined)
      expect(day.landShuttles ?? 0).toBeLessThan(layout.shuttles)
      if (day.trains) expect(layout.rail).toBeDefined()
    })

    // two tests, each with a limit of its own: filling a large yard takes longer than the half hour (#632)
    let started: ReturnType<typeof createSimulation> | undefined
    const start = () => (started ??= createSimulation(config, {}, { invariants: { sweepEvery: 500 } }))

    it('sets up its yard without breaking a rule', () => {
      expect(start().invariantReport().violations).toEqual([])
    })

    it('runs its first half hour without breaking a rule', () => {
      const sim = start()
      started = undefined // not kept in memory while the other scenarios run
      sim.runUntil({ time: 1800 })
      expect(sim.invariantReport().violations).toEqual([])
      expect(sim.now).toBeGreaterThan(0)
    })
  })
})
