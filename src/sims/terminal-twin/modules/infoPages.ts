/**
 * The pages of the Dashboard, the info window (#513, #518), as small typed values: what a link points at and what the history holds. Which of
 * them exist, and what draws them, is the registry's business (`components/info/pages.ts`); a link to a page that does
 * not exist yet shows as plain text.
 */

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

export const pageKey = (p: InfoPage): string => (p.page === 'type' ? `type:${p.kind}` : 'id' in p ? `${p.page}:${p.id}` : p.page)
export const samePage = (a: InfoPage, b: InfoPage): boolean => pageKey(a) === pageKey(b)
