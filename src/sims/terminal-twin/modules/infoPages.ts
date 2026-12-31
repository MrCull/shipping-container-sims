/**
 * The pages of the Dashboard, the info window (#513, #518), as small typed values: what a link points at and what the history holds. Which of
 * them exist, and what draws them, is the registry's business (`components/info/pages.ts`); a link to a page that does
 * not exist yet shows as plain text.
 */

import type { BayPlan, BayViewMode } from './bayView'
import type { GateFilter, GateView } from './gateBookings'

/** Machine types that can have pages, by the code used in the engine. */
export type MachineKind = 'sts' | 'shc' | 'asc'

export type InfoPage =
  /** The whole terminal at a glance: the Dashboard's front page. */
  | { page: 'overview' }
  /** The KPI charts, and the final report of the run. */
  | { page: 'charts' }
  | { page: 'report' }
  /** Every machine of every type. */
  | { page: 'equipment' }
  /** Every machine of one type. */
  | { page: 'type'; kind: MachineKind }
  /** One machine, by its id. */
  | { page: 'machine'; id: string }
  /** The whole yard. */
  | { page: 'yard' }
  /** One yard block, by its id; `bay` is the one to show end on, else the page picks it. */
  | { page: 'block'; id: string; bay?: number }
  /** The trains (#564), and one of them by its id. */
  | { page: 'trains' }
  | { page: 'train'; id: string }

/**
 * The windows over the 3D view that a page can lead to and come back from (#519). What is left out stays as the window has
 * it, or gets its default.
 */
export type InfoPanel =
  /** The bay viewer on a ship. */
  | { panel: 'ship'; vesselId: string; mode: BayViewMode; bay?: number; plan?: BayPlan }
  /** The truck bookings; `filter` is that of the list. */
  | { panel: 'gate'; view: GateView; filter?: GateFilter }

/** Anything a link can lead to. */
export type InfoTarget = InfoPage | InfoPanel

export const isPanel = (x: InfoTarget): x is InfoPanel => 'panel' in x

export const pageKey = (p: InfoPage): string => (p.page === 'type' ? `type:${p.kind}` : 'id' in p ? `${p.page}:${p.id}` : p.page)
export const samePage = (a: InfoPage, b: InfoPage): boolean => pageKey(a) === pageKey(b)
