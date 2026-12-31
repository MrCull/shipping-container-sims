/**
 * One terminal version and one operating day make a `ScenarioConfig`: the only way a preset is built (#594). Positions are
 * derived from the counts (`scenario/layout.ts`), not placed by hand. Pure.
 */
import { BAY_PITCH_M, RACK_GAP_M } from '../engine/yardLayout'
import { DEFAULT_HOURLY_PROFILE, ScenarioBuilder } from '../scenario/builder'
import { deriveBlockXs, deriveSts } from '../scenario/layout'
import { NORMAL_ARRIVAL_FILL } from '../scenario/robBays'
import type { ScenarioConfig } from '../scenario/types'
import type { CatalogueScenario, CatalogueTerminal, ReadyVersion } from './types'

/**
 * #525: share of the starting imports a truck may collect from the first minute, in every preset. [A] unverified: on the peak
 * day it lets every booking up to about 18:30 have the job it asked for, and the rest of the imports ripen during the run.
 */
export const IMPORTS_READY_PCT = 75

/** Options a preset builder takes (#355 retro): `movesScale` replaces the day's own moves scale (`tt:run --moves-scale`). */
export interface PresetOptions {
  movesScale?: number
}

export function composeDay(terminal: Pick<CatalogueTerminal, 'id'>, version: ReadyVersion, scenario: CatalogueScenario, opts: PresetOptions = {}): ScenarioConfig {
  const { layout } = version
  const day = scenario.operating
  const vessels = day.ships(opts.movesScale)
  const landShuttles = day.landShuttles ?? 0
  const start = new Date(Date.parse(`${version.startDate}T00:00:00Z`) + day.startClockS * 1000)
  const b = new ScenarioBuilder(scenario.preset, scenario.description)
    .seed(day.seed)
    .stsKinematics({ overlap: true })
    .ascKinematics({ hoistLoaded: layout.ascHoist.loaded, hoistEmpty: layout.ascHoist.empty })
    .moveVariation(10)
    .driverVariability(10)
    .startAt(start.toISOString().replace('.000Z', 'Z'))
    .clockStart(day.startClockS)
    .quay(layout.quayM, { mooringS: 1800, unmooringS: 1200, ...(layout.planPace ? { planPace: layout.planPace } : {}), ...(layout.cranesCooperate ? { workAroundNeighbours: true, waitForCranes: true } : {}) })
    .vessels(vessels)
    .shcs(layout.shuttles - landShuttles, { liftHeightM: layout.shuttleLiftM })
    .queueAreas(layout.queueAreas)
    .decisions({ points: { shcDispatch: { strategy: 'chained-nearest' }, wtpPadSelection: { strategy: layout.padSelection ?? 'balanced' }, transferStallSelection: { strategy: 'spread-drops' } } })
    .ascsPerBlock(layout.ascsPerBlock)
    .cargo({ ...(day.sizeMix ? { sizeMix: day.sizeMix } : {}), ...(day.emptyShare !== undefined ? { emptyShare: day.emptyShare } : {}), ...(day.lines ? { lines: day.lines } : {}), ...(day.reeferShare !== undefined ? { reeferShare: day.reeferShare } : {}) })
    .yardStart({ ...day.yardStart, importsReadyPct: IMPORTS_READY_PCT })
    .landside({
      // #525: the run's ships are all here within hours, so the exports trucks bring are for ships of the days after
      exportsForLaterCalls: true,
      hourlyProfile: (day.truckProfile ?? DEFAULT_HOURLY_PROFILE).map((n) => Math.round(n * day.truckScale)),
      gate: { oogLane: true, ...layout.gate },
      ...(layout.truckRoad ? { truckRoad: layout.truckRoad } : {}),
      ...(day.appointments ? { appointments: day.appointments } : {}),
      ...(day.holding ? { holding: day.holding } : {}),
      ...(layout.truckArea ? { handover: { kind: 'gate-area', ...layout.truckArea, carriers: landShuttles } } : {}),
      ...(layout.accessRoad ? { accessRoad: layout.accessRoad } : {}),
      ...(layout.exitRoad ? { exitRoad: layout.exitRoad } : {}),
    })
    .endWhen({ vesselsCompleted: vessels.length })
  if (day.portRotation) b.containerProps({ portRotation: day.portRotation })
  b.arrivalFill(NORMAL_ARRIVAL_FILL)
  if (day.emptyPool) b.emptyPool(day.emptyPool)
  if (layout.loadReleaseAhead) b.loadReleaseAhead(layout.loadReleaseAhead)
  if (layout.yardReserve) b.yardReserve(layout.yardReserve)
  if (layout.booms) b.subsystems({ boom: 'real' })
  b.layout(layout.groundLanes).apron(layout.apron)
  const base = b.build()
  const sts = deriveSts({ ...base, sts: [{ id: `STS${layout.stsFirst}`, gantryX: 0, groundPositions: 3 }] }, layout.sts, layout.quayM)
  for (const s of sts) {
    const craneClass = layout.stsClasses?.[s.id]
    b.sts(s.id, { gantryX: s.gantryX, groundPositions: s.groundPositions, ...(craneClass ? { craneClass } : {}) })
  }
  // two racks take the room of one bay, so that the blocks end in line
  const rackedBays = (id: string, blockBays: number): { bays: number; reeferRacks?: number } => {
    const racks = layout.reeferRacks ? (layout.reeferRacks[id] ?? 1) : 0
    return racks > 0 ? { bays: blockBays - Math.round(((racks - 1) * RACK_GAP_M) / BAY_PITCH_M), reeferRacks: racks } : { bays: blockBays }
  }
  deriveBlockXs(layout.quayM, layout.blocks, layout.yardPlacement).forEach((x, i) => {
    const id = `B${String(i + 1).padStart(2, '0')}`
    b.block(id, { x, wtpPads: layout.padsPerRow, tiers: layout.tiers, ...(layout.truckPlaces ? { transferStalls: layout.truckPlaces } : {}), ...rackedBays(id, layout.blockBays?.[i] ?? layout.bays) })
  })
  if (layout.rows) b.yardRows(layout.rows)
  if (layout.yardPlacement) b.yardPlacement(layout.yardPlacement)
  return {
    ...b.build(),
    ...(layout.rail && day.trains ? { rail: structuredClone({ timetable: day.trains, ...layout.rail }) } : {}),
    site: { terminalId: terminal.id, versionId: version.id, dayId: scenario.day },
  }
}
