/**
 * The pages of the info window (#513), as small typed values: what a link points at and what the history holds. Which of
 * them exist, and what draws them, is the registry's business (`components/info/pages.ts`); a link to a page that does
 * not exist yet shows as plain text.
 */

/** Machine types that can have pages, by the code used in the engine. */
export type MachineKind = 'sts' | 'shc' | 'asc'

export type InfoPage =
  /** Every machine of every type. */
  | { page: 'equipment' }
  /** Every machine of one type. */
  | { page: 'type'; kind: MachineKind }
  /** One machine, by its id. */
  | { page: 'machine'; id: string }
  /** One yard block, by its id. */
  | { page: 'block'; id: string }

export const pageKey = (p: InfoPage): string => (p.page === 'equipment' ? p.page : p.page === 'type' ? `type:${p.kind}` : `${p.page}:${p.id}`)
export const samePage = (a: InfoPage, b: InfoPage): boolean => pageKey(a) === pageKey(b)
