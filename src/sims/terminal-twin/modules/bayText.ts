/** Words of the bay viewer that more than one of its components says. */
import { t, type MessageKey } from '../i18n/messages'
import type { BayPlan, CellStatus } from './bayView'

/** A done cell reads "Loaded" in the load plan and "Discharged" in the discharge plan. */
export const statusText = (s: CellStatus, plan: BayPlan): string => t((s === 'done' ? `bayViewer.status.done.${plan}` : `bayViewer.status.${s}`) as MessageKey)
