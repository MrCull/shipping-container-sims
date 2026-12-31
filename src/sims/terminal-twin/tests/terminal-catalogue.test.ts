/** The terminals, versions and scenarios the start screen offers (`terminals/catalogue.ts`): whole, and pointing at real presets. */
import { describe, expect, it } from 'vitest'
import { t } from '../i18n/messages'
import { scenarioDisplayName } from '../modules/scenarioPicker'
import { presets } from '../terminals/presets'
import { DAY_NAMES, placeOf, presetOf, TERMINAL_CATALOGUE, terminalReady, versionOf, type CatalogueTerminal } from '../terminals/catalogue'

const TTI = TERMINAL_CATALOGUE[0]!
const planned = { id: '2030', label: 'terminal.version.today', scenarios: [] } as const

describe('terminal catalogue', () => {
  it('holds every preset once, and nothing else', () => {
    const listed = TERMINAL_CATALOGUE.flatMap((x) => x.versions.flatMap((v) => v.scenarios.map((s) => s.preset)))
    expect([...listed].sort()).toEqual(Object.keys(presets).sort())
  })

  it('names a run by its terminal, its version where there are several, and its day where there are several', () => {
    for (const { terminal, version, scenario } of Object.keys(presets).map((p) => placeOf(p)!)) {
      const name = scenarioDisplayName(scenario.preset).toLowerCase()
      expect(name).toContain(t(terminal.name).toLowerCase())
      if (terminal.versions.length > 1) expect(name).toContain(t(version.label).toLowerCase())
      if (version.scenarios.length > 1) expect(name).toContain(t(DAY_NAMES[scenario.day]).toLowerCase())
    }
  })

  it('keeps the wanted day where a version has it, else takes its first', () => {
    const today = TTI.versions[0]!
    expect(presetOf(today, 'peak-day')).toBe('TTI Algeciras, peak day')
    expect(presetOf({ ...today, scenarios: today.scenarios.slice(0, 1) }, 'peak-day')).toBe('TTI Algeciras baseline')
    expect(presetOf(planned, 'peak-day')).toBeNull()
  })

  it('opens a terminal on the version last used, never on one still to come', () => {
    const later = { ...TTI.versions[0]!, id: 'later' }
    const terminal: CatalogueTerminal = { ...TTI, versions: [planned, TTI.versions[0]!, later] }
    expect(versionOf(terminal)?.id).toBe('today')
    expect(versionOf(terminal, 'later')?.id).toBe('later')
    expect(versionOf(terminal, planned.id)?.id).toBe('today')
    expect(terminalReady({ ...TTI, versions: [planned] })).toBe(false)
  })

  it('has no place for a test bench', () => {
    expect(placeOf('tracer-1sts-10-boxes')).toBeNull()
  })
})
