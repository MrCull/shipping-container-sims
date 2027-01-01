/** What the settings list as changed from the scenario as shipped (#636), for rows, blocks, units and hidden fields. */
import { describe, expect, it } from 'vitest'
import { makeVesselCall, DEFAULT_ASC_KINEMATICS, DEFAULT_SHC_KINEMATICS, DEFAULT_STS_KINEMATICS } from '../scenario/builder'
import { createFormatter } from '../i18n/format'
import { settingsChanges, type SettingsContext, type SetupFields } from '../modules/settingsChanges'

const shipped = (): SetupFields => ({
  quayLengthM: 400, stsCount: 2, vessels: [makeVesselCall('V001', { name: 'Ever Given', sizeClass: 'panamax', arrivalS: 0, discharge: 100 }), makeVesselCall('V002', { name: 'Madrid', sizeClass: 'panamax', arrivalS: 3600, discharge: 100 })],
  dwellMedianH: 48, poolCount: 0, poolAgeDays: 7, stsK: structuredClone(DEFAULT_STS_KINEMATICS), moveVariationPct: 0, driverVariabilityPct: 0,
  peakTrucks: 60, gateIn: 2, gateOut: 2, trucksAt: 'blocks', truckPlaces: 5, truckShuttles: 3, trainsPerDay: 0, doubleStack: false, decisions: {},
  modes: { quay: 'real', berth: 'real', yard: 'real' }, arrivalStow: 'layered', loadStowage: 'pod-blocks' as SetupFields['loadStowage'], endFields: { vessels: '', hours: '24', moves: '' },
  shcCount: 4, shcTwinCarry: false, shcK: structuredClone(DEFAULT_SHC_KINEMATICS), yardBlocks: Array.from({ length: 3 }, () => ({ bays: 20, tiers: 5, wtpPads: 5, transferStalls: 5 })),
  ascK: structuredClone(DEFAULT_ASC_KINEMATICS), avoidDigs: false, lashingTeams: '', ascsPerBlock: 2, startMode: 'prefilled', startTargetPct: 60, startWarmUpH: 24,
})
const context: SettingsContext = { fmt: createFormatter({ locale: 'en-GB', units: 'metric' }), imperial: false, speedFactor: 3.6, accelFactor: 1, hasShcs: true, hasBlocks: true, hasLandside: true, hasTrains: true, mayDoubleStack: true, startDate: new Date(2027, 0, 1) }

/** The changes `edit` makes, one line each. */
function changes(edit: (f: SetupFields) => void, more: Partial<SettingsContext> = {}): string[] {
  const to = shipped()
  edit(to)
  return settingsChanges(shipped(), to, { ...context, ...more }).flatMap((g) => g.changes.map((c) => `${g.title} | ${c.label} | ${c.from} | ${c.to}`))
}

describe('settingsChanges', () => {
  it('lists nothing for the scenario as shipped', () => expect(changes(() => {})).toEqual([]))

  it('names a speed in the chosen units, and drops it once it reads the same again', () => {
    expect(changes((f) => (f.stsK.gantry.vMax = 10 / 3.6))).toEqual([expect.stringMatching(/\| Gantry speed \(km\/h\) \| .* \| 10$/)])
    expect(changes((f) => (f.stsK.gantry.vMax = Number((DEFAULT_STS_KINEMATICS.gantry.vMax * 3.6).toFixed(2)) / 3.6))).toEqual([])
  })

  it('says no limit for lashing teams left empty (#661)', () => {
    expect(changes((f) => (f.lashingTeams = 2))).toEqual(['Vessel planning | Lashing teams per ship | no limit | 2'])
  })

  it('names a decision point with its strategy, and not a default that was chosen by hand', () => {
    expect(changes((f) => (f.decisions = { points: { stsGroundPosition: { latency: { delay: { kind: 'fixed', ms: 500 } } } } }))).toEqual(['stsGroundPosition | Latency | None | Fixed', 'stsGroundPosition | Delay (ms) | – | 500'])
    expect(changes((f) => (f.decisions = { points: { stsGroundPosition: { latency: { delay: { kind: 'none' }, errorPct: 0 } } } }))).toEqual([])
  })

  it('names a tuned number of a strategy in full, and says none where a strategy does not take it (#652)', () => {
    const tuned = (strategy: string, params?: Record<string, number>) => (f: SetupFields) => (f.decisions = { points: { wtpPadSelection: { strategy, params } } })
    expect(changes(tuned('balanced', { BALANCED_FILL_M: 6000.001 }))).toEqual(['wtpPadSelection | Strategy | first-free | balanced', 'wtpPadSelection | Weight of a full block (m) | – | 6,000.001'])
    const [from, to] = [shipped(), shipped()]
    tuned('balanced', { BALANCED_FILL_M: 3000 })(from)
    tuned('balanced')(to)
    expect(settingsChanges(from, to, context).flatMap((g) => g.changes)).toEqual([{ label: 'Weight of a full block (m)', from: '3,000', to: '6,000' }])
  })

  it('puts a ship under her name, and new and lost ships in one line each, never by id', () => {
    const lines = changes((f) => {
      f.vessels[0].discharge = 250
      f.vessels[1] = makeVesselCall('V003', { name: 'V003', sizeClass: 'panamax', arrivalS: 0, discharge: 1 })
    })
    expect(lines).toEqual(['Ever Given | Discharge | 100 | 250', 'Vessels | Added | – | Ship in row 2', 'Vessels | Removed | Madrid | –'])
  })

  it('sums up a schedule that was generated anew', () => {
    const lines = changes((f) => (f.vessels = [makeVesselCall('V001', { name: 'Other', sizeClass: 'panamax', arrivalS: 0, discharge: 1 })]))
    expect(lines).toEqual(['Vessels | All ships replaced | 2 ships of the scenario | 1 ship of your own'])
  })

  it('says "all blocks" once, and a single block by its number', () => {
    expect(changes((f) => f.yardBlocks.forEach((b) => (b.tiers = 4)))).toEqual(['All blocks | Tiers | 5 | 4'])
    expect(changes((f) => (f.yardBlocks[1].bays = 30))).toEqual(['Block 2 | Bays (20 ft) | 20 | 30'])
    expect(changes((f) => f.yardBlocks.pop())).toEqual([expect.stringMatching(/\| Blocks \| 3 \| 2$/)])
  })

  it('leaves out what the dialog hides', () => {
    expect(changes((f) => (f.truckPlaces = 9))).toEqual([])
    expect(changes((f) => (f.startWarmUpH = 9))).toEqual([])
    expect(changes((f) => (f.shcCount = 9), { hasShcs: false })).toEqual([])
  })

  it('reads an empty end condition as the field does', () => {
    expect(changes((f) => (f.endFields.hours = ''))).toEqual(['End conditions | Sim duration (hours) | 24 | Off'])
    expect(changes((f) => ((f.endFields as { hours: unknown }).hours = 24))).toEqual([])
  })
})
