/**
 * Setup tab arrival stow (#447): the dialog's `arrivalStow` override reaches the scenario the run starts with, and an
 * invalid combination reports the scenario validator's message on the Yard tab, where the selector sits.
 */
import { describe, expect, it } from 'vitest'
import { applyOverrides } from '../scenario/overrides'
import { composeScenario } from '../scenario/compose'
import { presets } from '../terminals/presets'
import { arrivalStowOf } from '../scenario/robBays'
import { validateScenario } from '../scenario/validate'
import { tabOfCheckKey } from '../modules/setupTabs'
import { t } from '../i18n/messages'

const base = presets['TTI Algeciras baseline']()

describe('arrival stow in the setup dialog (#447)', () => {
  it.each(['layered', 'rob-bays'] as const)('the override sets vesselPlanning.arrivalStow (%s) and keeps the other vessel-planning options', (stow) => {
    const config = composeScenario(base, { overrides: { arrivalStow: stow } })
    expect(arrivalStowOf(config)).toBe(stow)
    expect(config.vesselPlanning?.loadStowage).toBe(base.vesselPlanning?.loadStowage)
  })

  it('the load stowage override sets vesselPlanning.loadStowage beside the arrival stow', () => {
    const config = composeScenario(base, { overrides: { arrivalStow: 'layered', loadStowage: 'round-robin' } })
    expect(config.vesselPlanning).toMatchObject({ arrivalStow: 'layered', loadStowage: 'round-robin' })
  })

  it('no override keeps the scenario’s own arrival stow', () => {
    const own = { ...base, vesselPlanning: { ...base.vesselPlanning, arrivalStow: 'layered' as const } }
    expect(applyOverrides(own, {}).vesselPlanning?.arrivalStow).toBe('layered')
  })

  it('layered with ROB bays shows the validator message on the Yard tab', () => {
    const config = applyOverrides({ ...base, robBayFraction: 0.2 }, { arrivalStow: 'layered' })
    const { errors } = validateScenario(config)
    expect(errors.length).toBeGreaterThan(0)
    expect(errors.map((e) => tabOfCheckKey(e.key))).toEqual(errors.map(() => 'yard'))
    expect(errors.map((e) => t(e.key, e.params)).join('\n')).toMatch(/arrivalStow: 'rob-bays'/)
  })
})
