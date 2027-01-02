/**
 * Terminal Twin engine, the single public entry point.
 *
 * Everything outside `engine/` (CLI, tests, Web Worker host, dev API) imports
 * from here only. No DOM, Vue, Three.js or Node imports are allowed inside
 * `engine/` (enforced by ESLint) so it runs in Node and in a Web Worker.
 */
export * from './kinematics'
export * from './transit'
export type { EngineEvent, EventEnvelope, EventOf, EventPayloads, EventSubjects, EventType } from './events'
export type {
  CustodyKind,
  CustodyRef,
  CustodyRecord,
  ContainerState,
  StsState,
  VesselState,
  VesselSlotState,
  ShcState,
  LandCarrierState,
  LandJob,
  CassetteTractorState,
  StackerState,
  TrainBox,
  TrainState,
  TrainStatus,
  ShcStatus,
  ShcJob,
  WtpPadState,
  AscState,
  AscStatus,
  AscJob,
  TruckState,
  RailTractorState,
  TruckLeg,
  TruckStatus,
  VesselStatus,
  TransferStallState,
  HoldingPositionState,
  LandsideState,
  Appointment,
  AppointmentBook,
  YardBlockState,
  YardSlotState,
} from './state'
export {
  BLOCK_ROWS,
  ascSpanM,
  extraSpanM,
  maxTransferStalls,
  yardRows,
  ROW_PITCH_M,
  BAY_PITCH_M,
  TIER_PITCH_M,
  blockSpec,
  blockSpecs,
  boxSpan,
  candidateSlots,
  reservedStacksOf,
  reserveFields,
  stackIndex,
  REEFER_MAX_TIERS,
  parseYardSlotId,
  yardSlotId,
  rowX,
  bayZ,
  bayAtZ,
  slotZ,
  stacksEndZ,
  rackZs,
  facesQuay,
  RACK_GAP_M,
  BAYS_PER_RACK,
  blockCells,
  firstRackBay,
  tierLimit,
  yardBaseY,
  yardBaseHeights,
  travelHoistM,
  ASC_MIN_SEPARATION_M,
  RAIL_SEGMENT_M,
  ascStartZ,
  railEndZ,
  railSegmentIds,
  railSegmentSpan,
  railStartZ,
  transferStallLayout,
  transferStallId,
  transferStallZ,
  STALL_PITCH_M,
  STALL_LENGTH_M,
  TRUCK_DECK_M,
} from './yardLayout'
export type { BlockSpec, YardCandidate, YardStacks, TransferStallLayout } from './yardLayout'
export { ascPoseAt } from './subsystems/asc'
export { ascIdOf, ascIndexOf, resolveSubsystemModes, trainTimesOf, stsBoom, stsLimits, stsParkPose, stsSafeHoist, STS_LAND_RAIL_Z, STS_RAIL_GAUGE_M, STS_WATER_RAIL_Z } from './state'
export { stsCanWork } from './subsystems/berth'
export { canTwinCarry, halfPlaceId, isPlaceFree, parsePlaceId, twinInSeparateLanes, type TwinHalf } from './twinPositions'
export { buildLaneGraph, laneGraphOf, padPlace, shortestPath, wtpPadLayout, apronLayout, lastPadRowZ, STRADDLE_CARRY_M, DEFAULT_APRON_LAYOUT } from './laneGraph'
export { laneAccess, laneRoute, validateLaneLayout } from './laneGraph'
export { laydownEdgeZ } from './hatch'
export { bodiesMeet, SHC_BODY_HALF_WIDTH_M } from './shcClearance'
export { crossingOpen, gantryClearAt, railCrossings } from './craneClearance'
export type { LaneGraph, LaneNode, LaneEdge, ConflictZone, WtpPadLayout } from './laneGraph'
export { buildLandsideGraph, landsideGraphOf, landsideRoute, roadLine, hasLandside, isRailTractorId, isRailGantryId, isCassetteId, isCassetteTractorId, isRailVehicleId, cassetteId, cassetteTractorId, railTractorId, railTractorsOf, TRACTOR_BAY_PITCH_M, stallReverseOf, DEFAULT_STALL_REVERSE, queueSlotAt, QUEUE_PITCH_M, OUT_ROAD_SECTION_M, GATE_LANE_W_M, GATE_OOG_LANE_W_M, GATE_ISLAND_W_M, HOLDING_PITCH_M, TRUCK_TURN_RADIUS_M, ROAD_HALF_WIDTH_M, TRUCK_FRONT_M } from './landsideGraph'
export { addToRuns, BOGIE_M, drivenLeg, driveYaw, FRONT_AXLE_M, KINGPIN_M, MAX_STEER_RAD, onRuns, pathPoints, roundedPath, TRUCK_BOX20_OFFSET_M, truckLoadOffsetM, truckOnPath, type DrivenLeg, type PlanPoint, type TruckPath, type TruckRun } from './truckPath'
export { clearTruckStart, drawnTrip, type DrawnTrip } from './truckClearance'
export { arrivalDrive, moveUpDrive, QUEUE_GAP_M, type QueueDrive } from './gateQueue'
export type { LandsideGraph, LandsideNode, LandsideEdge, LandsideZone, GateLaneLayout, HoldingLayout } from './landsideGraph'
export { soonerByWaiting, type WaitCrane } from './subsystems/craneWait'
export { neighbourBaysNear } from './subsystems/neighbourBays'
export { landCarrierGraphOf, landCarrierPositionAt, handoverOf, isLandCarrierId, isLandPadId, blockPadPlace, HANDOVER_ID, CARRIER_CLEAR_M, PLACE_PITCH_M } from './landCarrierGraph'
export { isRowPlaceId, RAIL_ROW_ID } from './landCarrierGraph'
export { cassettesOf, gantryYardOf, LANE_A_M, LANE_B_M, parkedTractors, STAND_AT_M, STAND_PITCH_M, STAND_TURN_DEG, trackPoint, trackYaw, yardPoint, yardYaw, type GantryYard } from './cassetteYard'
export { GANTRY_LEG_M, GANTRY_M, LEG_CLEAR_M, GANTRY_REST_M, GANTRY_TRAVEL_M, trackOf, workedTracks, parseWagonPlaceId, railCrossingOf, LOCOMOTIVE_M, railDefaults, railLayoutOf, RAIL_TOP_M, sectionMiddle, slotsOf, STACKER_TRAVEL_M, TRACK_CLEAR_M, wagonPlaceId, wagonPlaceX, wagonSection, WAGONS } from './railLayout'
export type { RailLayout, WagonPlace, WagonSpec } from './railLayout'
export { placeOnTrain, trainPlanProblems, trainWagons } from './trainPlan'
export type { PlacedBox, TrainBoxToPlace, TrainWagons } from './trainPlan'
export type { LandCarrierGraph, LandCarrierNode, LandPadLayout } from './landCarrierGraph'
export { truckPositionAt } from './subsystems/landside'
export { appointmentCap, appointmentWindowS, ATTENDANCES, attendanceOf, attendancePlan, countAttendance, driversStray, planAppointments, strayingOf, swapImpossibleJobs, type Attendance, type AttendanceCounts, type JobSupply } from './appointments'
export type { Reservation } from './reservations'
export type { ShcPhasePayload, AscPhasePayload, TruckLegInfo } from './events'
export { defaultHandlers } from './handlers'
export type { HandlerSet, GroundPositionRequest, GroundPositionReply } from './handlers'
export {
  DECISION_CONTRACT_VERSIONS,
  DECISION_POINT_IDS,
  DEFAULT_DECISION_TIMEOUT_MS,
} from './decisions/types'
export type {
  AsyncMode,
  DecisionHandler,
  DecisionPointConfig,
  DecisionPointId,
  DecisionReplies,
  DecisionRequestMessage,
  DecisionRequests,
  DecisionsConfig,
  LatencyDelay,
  LatencySpec,
  AscDispatchCandidate,
  AscDispatchReply,
  AscDispatchRequest,
  CranePlanReply,
  CranePlanRequest,
  GateLaneAssignmentReply,
  GateLaneAssignmentRequest,
  GateLaneOption,
  TransferStallOption,
  TransferStallSelectionReply,
  TransferStallSelectionRequest,
  ShcDispatchJob,
  ShcDispatchPad,
  ShcDispatchReply,
  ShcDispatchRequest,
  WtpPadSelectionReply,
  WtpPadSelectionRequest,
  RehandleCandidate,
  RehandleTargetReply,
  RehandleTargetRequest,
  WorkPackageInfo,
  WorkPackageReleaseReply,
  WorkPackageReleaseRequest,
  YardAllocationReply,
  YardAllocationRequest,
  YardBoxView,
} from './decisions/types'
export { yardGroupKey, yardGroupBreak, yardGroupingOn, yardBoxView, yardViewOfProps } from './decisions/yardGrouping'
export type { YardGroupBreak } from './decisions/yardGrouping'
export { digOutcome } from './decisions/yardStrategies'
export { balancedPadCost, cheapestFreePad, fillCostM, isFreePad, PAD_TIE_M, padDistanceM, queuedCostM, type PadWeights } from './decisions/padStrategies'
export { strategies, getStrategy, resolveStrategyParams, PREDISPATCH_MARGIN_PARAM } from './decisions/strategies'
export type { ExternalOutcome, ExternalRequest } from './decisions/runtime'
export { asTodayOrder } from './decisions/quayStrategies'
export { hatchClearPlan, hatchCost, orderBays } from './decisions/hatchClearPlan'
export type { StrategyDefinition, StrategyRegistry, DecisionPointStrategies, StrategyParamSpec, StrategyParams } from './decisions/strategies'
export type { DecisionRequestedPayload, DecisionResolvedPayload } from './events'
export type { HandlerKpiReport } from './kpis'
export type { SimQuery } from './query'
export type { InvariantViolation } from './invariants'
export type { PredictedReady } from './predictions'
export { checkInvariants, DEFAULT_SWEEP_EVERY, INVARIANTS, InvariantTracker, STALL_STRAND_LIMIT_S, STATE_NEUTRAL_EVENTS, stuckYardBlocks } from './invariants'
export type { KpiReport, HorizontalKpiReport, WorkPackageKpiReport, OrderingKpiReport, LandsideKpiReport } from './kpis'
export type { DigCounts, WorkPackage, WorkPackageKind, WorkPackageStatus, LoadOrder } from './state'
export type { HatchPanelState, HatchPanelStatus, HatchLaydownSite } from './state'
export type { HatchKpiReport } from './kpis'
export { LASHING_WORK, type LashingWork } from './state'
export type { LashingKpiReport, LashingWorkReport } from './lashing'
export { hatchEnabled, hatchSettings, hatchLaydownProblems, laydownSites, laydownRect, laydownCentreZ, laydownTopY } from './hatch'
export { hashDigest, HASH_SEED, hashUpdate, type HashState } from './hash'
export { nextRandom, streamSeedState, type RngStream, type RngStreams, type SeededStream, type SideStream } from './rng'
export {
  createSimulation,
  restoreSimulation,
  ENGINE_VERSION,
  SNAPSHOT_SCHEMA_VERSION,
  checkSnapshotCompat,
  SnapshotCompatError,
} from './simulation'
export type {
  Simulation,
  SimulationOptions,
  SimSnapshot,
  SnapshotCompat,
  SimStatus,
  SimError,
  RunCondition,
  RunResult,
  StopReason,
  InvariantReport,
  InvariantStats,
  EventListener,
} from './simulation'
export { parseLogVerbosity, toLogRecord, eventSubsystem, eventLogLevel, LOG_LEVELS } from './logging'
export type { LogLevel, LogRecord, LogOptions, LogVerbosity } from './logging'
export { diffableText, diffEventLogs, jsonDifferences } from './runDiff'
export type { RunDiff, RunDiffOptions } from './runDiff'
export { stsProductivity, formatStsProductivity, STS_BUCKET_ENTER, STS_TIME_BUCKETS } from './stsProductivity'
export type { StsProductivityReport, StsTimeRow, StsTimeBucket } from './stsProductivity'
export { stsRailClasses, assertRailTotals, formatStsRailClasses } from './stsRailClasses'
export type { StsRailClassReport, RailClassRow, RailWaitingKind, RailBlockerKind, RailVessel } from './stsRailClasses'
export { boxWaits, BOX_WAIT_PATHS, BOX_WAIT_STAGES } from './boxWaits'
export type { BoxWait, BoxWaitOptions, BoxWaitPath, BoxWaitPathRow, BoxWaitReport, BoxWaitStage } from './boxWaits'
export { summarizeRun } from './summary'
export type { RunSummary } from './summary'
export { SHC_OPERATIONAL_STATES, SHC_STATUSES, landCarrierOperationalState, shcOperationalState } from './shcStates'
export type { ShcOperationalState } from './shcStates'
export { createKpiCollector, KPI_DEFS } from './kpi/collector'
export type { KpiSeries, KpiSeriesEntity, KpiSeriesReport, KpiCollector, KpiUnit, KpiEntityKind } from './kpi/collector'
export { hourBuckets, shiftBuckets, hourIndexOf, kpiClockOf, HOUR_S, SHIFT_S } from './kpi/clock'
export type { HourBucket, ShiftBucket, KpiClock } from './kpi/clock'
export { headlineKpis, highlightsOf } from './kpi/headline'
export type { HeadlineKpis, Highlight } from './kpi/headline'
export { exportRun, kpiReportJson, kpiReportCsv, eventLogJson, eventLogCsv, EXPORT_FILES, KPI_REPORT_FORMAT } from './export'
export type { ExportKind } from './export'
export { buildTimeline } from './kpi/timeline'
export type { TimelineReport, VesselTimelineRow, TimelinePackage, TimelineWorkPackage, TimelineWindow } from './kpi/timeline'
export { createEventJson } from './eventJson'
export { yardCapacityCells, planPrefill, prefillOf, yardPlacerOf } from './prefill'
export { yardIndexOf, indexYardSlotAdded, indexYardSlotRemoved } from './yardIndex'
export { cellKey, cellOfKey, occupancySlotCleared, occupancySlotFilled, vesselOccupancyOf } from './vesselOccupancy'
export { vesselSlotsOf, indexVesselSlotAdded, indexVesselSlotRemoved } from './vesselSlotIndex'
export { blockersOf, boxesAbove, rehandleRoomFor } from './subsystems/rehandle'
export type { PrefillPlan, PrefillImport, YardPlacer } from './prefill'
export { validateScenario, validateSubsystemModes, assertValidScenario, ScenarioValidationError, peakTrucksPerHour } from '../scenario/validate'
export type { ScenarioCheck } from '../scenario/validate'
export { stsCycleGeometry, stsNominalCycle, shcNominalCycle, ascNominalCycle, profileValid } from './cycleTime'
export type { CycleReadout, StsCycleGeometry } from './cycleTime'
export { orderDischarge, orderLoad, countDischargeSplits, DEFAULT_VESSEL_ORDERING, DEFAULT_STOW_SEQUENCE, stowSequenceOf, vesselOrderingOf, type OrderBox, type OrderCell, type OrderEntry } from './vesselOrdering'

export { planAccuracy, readCranePlan, cranePackageIds } from './cranePlan/plan'
export type { CranePlanView, PlanPackageView, PlanAccuracy } from './cranePlan/plan'
export { estimateTimes } from './cranePlan/estimate'
export { claimSite } from './cranePlan/laydown'
export { walkRail } from './cranePlan/railWalk'
export type { RailCrane } from './cranePlan/railWalk'
export type { BoomPassing, EstimatorParams } from './cranePlan/estimate'
export { validatePlan } from './cranePlan/validate'
export { predictConflicts } from './cranePlan/conflicts'
export type { BayTransfer, BayTransferProblem, ConflictWindow, CranePlanRecord, PlanPackage, PlanCrane } from './cranePlan/types'
export { bayTransferProblem, transferredCranes } from './cranePlan/transfer'
export type { TruckDraw, TrucksFollowed } from './state'
export type { AscOutageProblem } from './subsystems/ascOutage'
export type { AscOutageView } from './subsystems/ascDispatch'
export { loweringStart, QUAY_CLEAR_HOIST_M, trolleyStart } from './stsOverlap'
export { balancedMovesSplit } from './decisions/quayStrategies'
