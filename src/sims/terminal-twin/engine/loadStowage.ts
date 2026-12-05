/**
 * Load stowage KPIs (spec #425, #428): how well a vessel's load plan is grouped, read when its work packages are made
 * (`createVesselPackages`, before any crane works it, so the discharge boxes are all still on board). Counted into
 * `state.kpis.loadStowage`; `kpiReport` turns the counters into the `loadStowage` block. Reads only, never changes the run.
 */
import { profileKey } from '../scenario/loadProfile'
import { cellCapacity, vesselClass } from '../scenario/vesselClasses'
import type { LoadStowageKpiCounters, SimState, VesselSlotState, WorkPackage } from './state'

const cellOf = (s: { bay: number; row: number; tier: number }): string => `${s.bay}:${s.row}:${s.tier}`

const counters = (state: SimState): LoadStowageKpiCounters =>
  (state.kpis.loadStowage ??= { loadPackages: 0, profileSum: 0, loadBoxes: 0, freedCellBoxes: 0, vessels: {} })

/** Distinct profiles of a load package: its booked boxes' profiles; an empties package is one profile. */
export function packageProfiles(state: SimState, pkg: WorkPackage): number {
  if (pkg.emptyReq) return 1
  const keys = new Set<string>()
  for (const id of pkg.containerIds) {
    const c = state.containers[id]
    if (c) keys.add(profileKey({ pod: c.props.pod, laden: c.full, size: c.size }))
  }
  return keys.size
}

/**
 * Record a vessel's load packages and, the first time the vessel is seen, its bookings: load boxes (booked boxes and
 * empties requirements) and how many of them sit in a cell a discharge box is in now (it will leave before the load:
 * counted per cell, any shape), and the arrival fill (cells with a ROB or discharge box over the class's cells).
 */
export function recordLoadStowage(state: SimState, vesselId: string, loadPackages: WorkPackage[], isLoadSlot: (s: VesselSlotState) => boolean): void {
  const k = counters(state)
  for (const p of loadPackages) {
    k.loadPackages++
    k.profileSum += packageProfiles(state, p)
  }
  if (k.vessels[vesselId]) return
  const vessel = state.vessels[vesselId]
  const slots = Object.values(state.vesselSlots).filter((s) => s.vesselId === vesselId)
  const discharged = new Set(slots.filter((s) => s.purpose === 'discharge' && s.containerId !== null).map(cellOf))
  const filled = new Set(discharged)
  for (const b of vessel.robBoxes ?? []) filled.add(cellOf(b))
  let loadBoxes = 0
  let freed = 0
  for (const s of slots)
    if (isLoadSlot(s)) {
      loadBoxes++
      if (discharged.has(cellOf(s))) freed++
    }
  k.loadBoxes += loadBoxes
  k.freedCellBoxes += freed
  k.vessels[vesselId] = { cells: cellCapacity(vesselClass(vessel.sizeClass)), filledCells: filled.size, loadBoxes, freedCellBoxes: freed }
}
