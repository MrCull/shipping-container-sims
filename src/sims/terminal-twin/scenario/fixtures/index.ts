/**
 * Committed scenario fixtures, loadable by the UI, CLI and tests.
 * Add a fixture: define it in `definitions.ts`, run `pnpm run tt:fixtures`,
 * then import the JSON here.
 */
import type { ScenarioConfig } from '../types'
import asc1Sts10Boxes1Block from './asc-1sts-10-boxes-1block.json'
import asc2AscBlockConflict from './asc-2asc-block-conflict.json'
import craneSplit4Sts from './crane-split-4sts.json'
import dualTruck from './dual-truck-transaction.json'
import truckGateQueue from './truck-gate-queue.json'
import hatchCoverCycle from './hatch-cover-cycle.json'
import hatchLashingTeam from './hatch-lashing-team.json'
import hatchDeckOnly from './hatch-deck-only-no-open.json'
import truckAppointmentWindows from './truck-appointment-windows.json'
import truckAttendance from './truck-attendance.json'
import truckHoldingOverflow from './truck-holding-overflow.json'
import trainDoubleStacked from './train-double-stacked.json'
import trainInAndOut from './train-in-and-out.json'
import trainWithCassettes from './train-with-cassettes.json'
import trainWithTractors from './train-with-tractors.json'
import trucksBesideTheGate from './trucks-beside-the-gate.json'
import ascPreRetrieval from './asc-pre-retrieval.json'
import landsideMorningPeak from './landside-morning-peak.json'
import loadFixture from './load-1sts-10-boxes-1block.json'
import liveriesMixed from './liveries-mixed.json'
import mixedFixture from './mixed-discharge-then-load.json'
import rehandleRandomYard from './rehandle-random-yard.json'
import shc1Sts2Shc1Wtp from './shc-1sts-2shc-1wtp.json'
import shcQueueChained from './shc-queue-chained.json'
import shcPrepositioning from './shc-prepositioning.json'
import shcPairedDualCycle from './shc-paired-dual-cycle.json'
import tracer1Sts10Boxes from './tracer-1sts-10-boxes.json'
import transshipmentAToB from './transshipment-a-to-b.json'
import emptiesLoad from './empties-load-4-of-16.json'
import emptyAllocationIso from './empty-allocation-iso.json'
import stowMixed from './stow-mixed-20-40.json'
import reeferPoweredRows from './reefer-powered-rows.json'
import robBays from './rob-bays.json'
import yardGrouped from './yard-grouped.json'
import yardNoMixedLength from './yard-no-mixed-length.json'
import vesselOrderingPodWeight from './vessel-ordering-pod-weight.json'
import twin20Lift from './twin-20-lift.json'
import twinDischargeShc from './twin-discharge-shc.json'
import twoVesselsCompeteForBerth from './two-vessels-compete-for-berth.json'
import berthOvertaking from './berth-overtaking.json'
import boomBerthing from './boom-berthing.json'
import boomBridge from './boom-bridge.json'

export const fixtures: Record<string, ScenarioConfig> = {
  'tracer-1sts-10-boxes': tracer1Sts10Boxes as ScenarioConfig,
  'two-vessels-compete-for-berth': twoVesselsCompeteForBerth as ScenarioConfig,
  'berth-overtaking': berthOvertaking as ScenarioConfig,
  'boom-berthing': boomBerthing as ScenarioConfig,
  'boom-bridge': boomBridge as ScenarioConfig,
  'crane-split-4sts': craneSplit4Sts as ScenarioConfig,
  'vessel-ordering-pod-weight': vesselOrderingPodWeight as ScenarioConfig,
  'twin-20-lift': twin20Lift as ScenarioConfig,
  'shc-1sts-2shc-1wtp': shc1Sts2Shc1Wtp as ScenarioConfig,
  'twin-discharge-shc': twinDischargeShc as ScenarioConfig,
  'shc-queue-chained': shcQueueChained as ScenarioConfig,
  'shc-prepositioning': shcPrepositioning as ScenarioConfig,
  'shc-paired-dual-cycle': shcPairedDualCycle as ScenarioConfig,
  'liveries-mixed': liveriesMixed as ScenarioConfig,
  'asc-1sts-10-boxes-1block': asc1Sts10Boxes1Block as ScenarioConfig,
  'asc-2asc-block-conflict': asc2AscBlockConflict as ScenarioConfig,
  'load-1sts-10-boxes-1block': loadFixture as ScenarioConfig,
  'mixed-discharge-then-load': mixedFixture as ScenarioConfig,
  'transshipment-a-to-b': transshipmentAToB as ScenarioConfig,
  'empties-load-4-of-16': emptiesLoad as ScenarioConfig,
  'empty-allocation-iso': emptyAllocationIso as ScenarioConfig,
  'rehandle-random-yard': rehandleRandomYard as ScenarioConfig,
  'dual-truck-transaction': dualTruck as ScenarioConfig,
  'truck-gate-queue': truckGateQueue as ScenarioConfig,
  'landside-morning-peak': landsideMorningPeak as ScenarioConfig,
  'hatch-cover-cycle': hatchCoverCycle as ScenarioConfig,
  'hatch-deck-only-no-open': hatchDeckOnly as ScenarioConfig,
  'hatch-lashing-team': hatchLashingTeam as ScenarioConfig,
  'truck-appointment-windows': truckAppointmentWindows as ScenarioConfig,
  'truck-attendance': truckAttendance as ScenarioConfig,
  'truck-holding-overflow': truckHoldingOverflow as ScenarioConfig,
  'train-in-and-out': trainInAndOut as ScenarioConfig,
  'train-double-stacked': trainDoubleStacked as ScenarioConfig,
  'train-with-cassettes': trainWithCassettes as ScenarioConfig,
  'train-with-tractors': trainWithTractors as ScenarioConfig,
  'trucks-beside-the-gate': trucksBesideTheGate as ScenarioConfig,
  'asc-pre-retrieval': ascPreRetrieval as ScenarioConfig,
  'yard-grouped': yardGrouped as ScenarioConfig,
  'yard-no-mixed-length': yardNoMixedLength as ScenarioConfig,
  'reefer-powered-rows': reeferPoweredRows as ScenarioConfig,
  'rob-bays': robBays as ScenarioConfig,
  'stow-mixed-20-40': stowMixed as ScenarioConfig,
}
