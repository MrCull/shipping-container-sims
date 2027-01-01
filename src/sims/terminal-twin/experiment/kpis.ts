/** The experiment KPI catalogue (spec #309): what each KPI is read from, its unit and which way is better. Runs in Node and in the browser (#653). */
import type { HeadlineKpis, KpiReport } from '../engine'
import { unfinishedWork } from '../modules/unfinishedWork'

export type KpiDirection = 'higher' | 'lower'

/** What a catalogue KPI is read from: one replicate's headline KPIs, full KPI report and invariant count. */
export interface ReplicateKpiSource {
  headline: HeadlineKpis
  report: KpiReport
  /** Trucks through the out gate that are still driving off: in the report's count of trucks here, though their visit is over. */
  trucksLeaving: number
  /** Total of `sts.wait-shc-s` over the cranes; null without any. */
  stsBoxWaitS: number | null
  invariantViolations: number
}

export interface ExperimentKpi {
  unit: string
  /** Which way is better. */
  direction: KpiDirection
  description: string
  /** Null when the KPI does not apply to the run (subsystem absent, nothing to average). */
  read: (src: ReplicateKpiSource) => number | null
}

const meanOrNull = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x !== null)
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null
}

/** The experiment KPI catalogue (spec #309), in report order. */
export const EXPERIMENT_KPIS: Record<string, ExperimentKpi> = {
  grossMovesPerHour: {
    unit: 'moves/h',
    direction: 'higher',
    description: 'Gross crane productivity, summed over the STS cranes',
    read: ({ headline }) => headline.grossMovesPerHour,
  },
  netMovesPerHour: {
    unit: 'moves/h',
    direction: 'higher',
    description: 'Net crane productivity (working time only), summed over the STS cranes',
    read: ({ headline }) => headline.netMovesPerHour,
  },
  movesDone: {
    unit: 'moves',
    direction: 'higher',
    description: 'Container moves completed',
    read: ({ headline }) => headline.movesDone,
  },
  vesselsDone: {
    unit: 'vessels',
    direction: 'higher',
    description: 'Vessels completed',
    read: ({ headline }) => headline.vesselsDone,
  },
  meanVesselTurnaroundS: {
    unit: 's',
    direction: 'lower',
    description: 'Mean berth-to-departure time over the vessels that departed',
    read: ({ report }) => meanOrNull(Object.values(report.vessels).map((v) => v.turnaroundS)),
  },
  meanAnchorageWaitS: {
    unit: 's',
    direction: 'lower',
    description: 'Mean anchorage wait over the vessels allocated a berth',
    read: ({ report }) => meanOrNull(Object.values(report.vessels).map((v) => v.anchorageWaitS)),
  },
  truckTurnaroundS: {
    unit: 's',
    direction: 'lower',
    description: 'Mean truck turnaround, arrival at the gate to gate-out',
    read: ({ headline }) => headline.truckTurnaroundS,
  },
  trucksCompleted: {
    unit: 'trucks',
    direction: 'higher',
    description: 'Truck visits completed (out of the gate)',
    read: ({ report }) => report.landside?.trucksOut ?? null,
  },
  trucksOutstanding: {
    unit: 'trucks',
    direction: 'lower',
    description: 'Trucks that have arrived and are not out of the gate at the end: queued at the gate or past it. Bookings still to come do not count',
    read: ({ report, trucksLeaving }) => {
      const { trucks } = unfinishedWork(report, trucksLeaving)
      return trucks && trucks.queued + trucks.past
    },
  },
  trainBoxesMissed: {
    unit: 'bookings',
    direction: 'lower',
    description: 'Boxes that missed the train they were booked on, over the trains that arrived (a box that misses two trains counts twice)',
    read: ({ report }) => report.rail?.missed ?? null,
  },
  trainMarginS: {
    unit: 's',
    direction: 'higher',
    description: 'Mean time the trains were ready before their deadline, below 0 for late. Only trains that got ready: read it with `trainsUnfinished`',
    read: ({ report }) => meanOrNull(Object.values(report.rail?.trains ?? {}).map((t) => t.spareS)),
  },
  trainsUnfinished: {
    unit: 'trains',
    direction: 'lower',
    description: 'Trains that arrived and are not ready to leave at the end, those that wait for their checks included',
    read: ({ report, trucksLeaving }) => unfinishedWork(report, trucksLeaving).trains,
  },
  shcEmptyTravelRatio: {
    unit: 'ratio',
    direction: 'lower',
    description: 'Empty share of SHC travel, mean over the SHCs',
    read: ({ headline }) => headline.shcEmptyTravelRatio,
  },
  shcBusyPct: {
    unit: '%',
    direction: 'lower',
    description: 'Share of time the SHCs spend moving, mean over the SHCs (lower: the same work with less driving)',
    read: ({ headline }) => headline.shcBusyPct,
  },
  ascUtilisationPct: {
    unit: '%',
    direction: 'lower',
    description: 'ASC utilisation, mean over the ASCs (lower: the same work with less crane time)',
    read: ({ headline }) => headline.ascUtilisationPct,
  },
  stsBoxWaitS: {
    unit: 's',
    direction: 'lower',
    description: 'Time the quay cranes waited on the shuttles and the yard, all cranes together',
    read: ({ stsBoxWaitS }) => stsBoxWaitS,
  },
  ascGantryM: {
    unit: 'm',
    direction: 'lower',
    description: 'How far the yard cranes drove along their blocks, all cranes together',
    read: ({ report }) => report.yard ? Object.values(report.yard.ascs).reduce((m, a) => m + a.gantryM, 0) : null,
  },
  rehandlesPerProductiveMove: {
    unit: 'ratio',
    direction: 'lower',
    description: 'Yard rehandles (blocker moves) per productive ASC move',
    read: ({ report }) => report.yard?.rehandles.perProductiveMove ?? null,
  },
  equipmentIdleS: {
    unit: 'equipment s',
    direction: 'lower',
    description: 'Equipment idle time caused by waiting on decisions, summed over the decision points',
    read: ({ report }) => Object.values(report.handlers).reduce((a, h) => a + h.equipmentIdleS, 0),
  },
  invariantViolations: {
    unit: 'violations',
    direction: 'lower',
    description: 'Invariant violations (any makes the replicate invalid)',
    read: ({ invariantViolations }) => invariantViolations,
  },
}

/** Read every catalogue KPI from one replicate. */
export function readExperimentKpis(src: ReplicateKpiSource): Record<string, number | null> {
  const kpis: Record<string, number | null> = {}
  for (const [name, k] of Object.entries(EXPERIMENT_KPIS)) kpis[name] = k.read(src)
  return kpis
}
