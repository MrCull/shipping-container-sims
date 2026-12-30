/**
 * Work packages (TT-10): one STS's moves for one bay section (deck or hold) of
 * one vessel, discharge or load. An STS only works packages the
 * `workPackageRelease` decision point has released, in sequence.
 *
 *   first cranePlan ask for a vessel → createVesselPackages (no crane yet; all
 *   discharge packages, bay by bay with deck before hold, then all load
 *   packages, bay by bay with hold before deck; with hatch covers bay by bay)
 *   → cranePlan reply (each crane's bays and package order, #355)
 *   → assignPackages → workPackageRelease (asked at assignment and whenever a package starts or
 *   completes) → WorkPackageReleased → [load: pumpLoadPrep starts the yard work]
 *   → WorkPackageStarted (the crane starts it: `lead time` = release → start)
 *   → … moves … → WorkPackageCompleted → next package, or StsWorkComplete.
 *
 * `StsState.workQueue` holds the boxes of the active package.
 */
import type { EngineContext, ReactorMap } from '../context'
import type { SimState, StsState, VesselSlotState, WorkPackage } from '../state'
import { hatchPanelOfRow, vesselClass } from '../../scenario/vesselClasses'
import { compareKeys, loadSequenceKey } from '../../scenario/exportYard'
import { resolveContainerProps } from '../../scenario/containerProps'
import { countDischargeSplits, countLoadBreaks, orderDischarge, orderLoad, stowSequenceOf, vesselOrderingOf } from '../vesselOrdering'
import { continueWork } from './quay'
import { cranePackageIds, maybeReplan } from '../cranePlan/plan'
import { takeOtherBay } from './neighbourBays'
import { pumpLoadPrep } from './loadPrep'
import { recordLoadStowage } from '../loadStowage'
import { loadStowageOf } from '../../scenario/loadBooking'
import { profileOfContainer } from '../../scenario/loadProfile'
import { raiseEmptiesRequired } from './empties'
import { hatchActive, hatchBlocker, hatchOpenPanel, openingPanels, prepareHatches, startHatchJob, waitForHatch } from './hatch'

/** Export boxes are loaded only when the quay, SHC and ASC subsystems run (they carry and fetch the boxes). */
export const loadActive = (state: SimState): boolean => state.subsystems.quay !== 'off' && state.subsystems.shc !== 'off' && state.subsystems.asc !== 'off'

/** Packages kept released ahead of the active one (`config.workPackages.releaseAhead`, default 2). */
export const releaseAhead = (ctx: EngineContext): number => ctx.config.workPackages?.releaseAhead ?? 2

/** A slot that still has a box to load: booked export / transshipment box, or an empties requirement. */
export const isLoadSlot = (s: VesselSlotState): boolean =>
  (!!s.loadPurpose || ((s.purpose === 'load' || s.purpose === 'transshipment') && s.containerId === null)) && (!!s.plannedContainerId || !!s.emptyReq)

/**
 * True when no slot of the cell (bay, row, tier; either half) still holds a box that arrived on the vessel: a load box
 * may go into a shared cell (#203) only once its discharge box has left. Load boxes already in the cell (the other half
 * of a twin-20 pair) do not count.
 */
export const cellIsEmpty = (state: SimState, slotId: string): boolean => {
  const at = state.vesselSlots[slotId]
  return !Object.values(state.vesselSlots).some(
    (o) => o.vesselId === at.vesselId && o.bay === at.bay && o.row === at.row && o.tier === at.tier && o.containerId !== null && o.purpose === 'discharge',
  )
}

/** Boxes a package moves (an empties package counts its required empties before they are allocated). */
export const packageMoves = (p: WorkPackage): number => (p.emptyReq ? p.emptyReq.count : p.containerIds.length) // 0 for a hatch package

const section = (deck: boolean): 'deck' | 'hold' => (deck ? 'deck' : 'hold')

/**
 * Grouped load stowage (#431, 0.69.0): reorder a load sequence so each band (the slots of one bay section with one
 * `bandOf` key: an empties requirement or a profile) is one contiguous run, and so becomes one package. Sections keep
 * their order; in a section the bands go lowest first: the next band is the earliest (in the given sequence) whose
 * every slot sits on a slot already loaded, on one of its own band, or on no load slot. Should no band be ready (two
 * bands each under the other), the band of the lowest slot left goes in part, its slots that are ready, and the rest
 * of it later. Inside a band the given order stays (tier first), so no box is ever loaded onto an empty cell.
 */
export function bandSequence(load: VesselSlotState[], bandOf: (s: VesselSlotState) => string): VesselSlotState[] {
  const out: VesselSlotState[] = []
  const sections = new Map<string, VesselSlotState[]>()
  for (const s of load) {
    const k = `${s.bay}:${s.deck}`
    sections.set(k, [...(sections.get(k) ?? []), s])
  }
  for (const slots of sections.values()) {
    const at = new Map<string, VesselSlotState[]>()
    for (const s of slots) {
      const k = `${s.row}:${s.tier}`
      at.set(k, [...(at.get(k) ?? []), s])
    }
    const below = (s: VesselSlotState) => at.get(`${s.row}:${s.tier - 1}`) ?? []
    const bands = new Map<string, VesselSlotState[]>()
    for (const s of slots) bands.set(bandOf(s), [...(bands.get(bandOf(s)) ?? []), s])
    const done = new Set<string>()
    const ready = (s: VesselSlotState, band: string) => below(s).every((b) => done.has(b.id) || bandOf(b) === band)
    while (bands.size > 0) {
      let next = [...bands].find(([band, list]) => list.every((s) => ready(s, band)))
      if (!next) {
        const low = [...bands.values()].flat().reduce((a, b) => (b.tier < a.tier ? b : a))
        const band = bandOf(low)
        next = [band, (bands.get(band) as VesselSlotState[]).filter((s) => below(s).every((b) => done.has(b.id)))]
      }
      const [band, list] = next
      for (const s of list) done.add(s.id)
      out.push(...list)
      const left = (bands.get(band) as VesselSlotState[]).filter((s) => !done.has(s.id))
      if (left.length > 0) bands.set(band, left)
      else bands.delete(band)
    }
  }
  return out
}

/** The crane's packages in work order. */
export const packagesOf = (state: SimState, sts: StsState): WorkPackage[] => cranePackageIds(state, sts).map((id) => state.workPackages[id])

/**
 * Create the packages of a vessel's work bays (all `planned`, no crane yet), in creation order: every discharge package
 * bay by bay (deck before hold), then every load package bay by bay (hold before deck); with hatch covers bay by bay
 * (deck discharge, remove, hold discharge, hold load, replace, deck load). Made when the crane plan is first asked
 * (#355): the plan only assigns and orders them (`assignPackages`). A crane's share of this order is today's plan.
 */
export function createVesselPackages(ctx: EngineContext, vesselId: string, bays: number[]): WorkPackage[] {
  const { state } = ctx
  const inBays = new Set(bays)
  const slots = Object.values(state.vesselSlots).filter((s) => s.vesselId === vesselId && inBays.has(s.bay))
  let discharge = slots
    .filter((s) => s.purpose === 'discharge' && s.containerId !== null)
    .sort(
      (a, b) =>
        a.bay - b.bay ||
        Number(b.deck) - Number(a.deck) ||
        b.tier - a.tier ||
        a.row - b.row ||
        (a.half === 'fore' ? 1 : 0) - (b.half === 'fore' ? 1 : 0),
    )
  let load = loadActive(state)
    ? slots
        .filter(isLoadSlot)
        .sort((a, b) => compareKeys(loadSequenceKey(a), loadSequenceKey(b)))
    : []
  if (vesselOrderingOf(ctx.config) === 'pod-weight') {
    const ports = resolveContainerProps(ctx.config).portRotation.ports
    const entry = (id: string | null | undefined) => (id ? state.containers[id] : undefined)
    const dischargeSeq = orderDischarge(
      discharge.map((slot) => ({ slot, box: entry(slot.containerId) })),
      ports,
      stowSequenceOf(ctx.config),
    )
    const loadSeq = orderLoad(
      load.map((slot) => ({ slot, box: entry(slot.plannedContainerId) })),
      ports,
    )
    const k = (state.kpis.ordering ??= { discharge: { boxes: 0, groupSplits: 0 }, load: { boxes: 0, podOnEarlier: 0, heavyOnLight: 0 } })
    k.discharge.boxes += dischargeSeq.length
    k.discharge.groupSplits += countDischargeSplits(dischargeSeq, ports)
    const breaks = countLoadBreaks(loadSeq, ports)
    k.load.boxes += loadSeq.filter((e) => e.box).length
    k.load.podOnEarlier += breaks.podOnEarlier
    k.load.heavyOnLight += breaks.heavyOnLight
    discharge = dischargeSeq.map((e) => e.slot)
    load = loadSeq.map((e) => e.slot)
  }
  const make = (kind: WorkPackage['kind'], bay: number, sec: 'deck' | 'hold'): WorkPackage => {
    const pkg: WorkPackage = {
      id: `WP${++state.nextWorkPackage}`,
      stsId: '',
      vesselId,
      kind,
      section: sec,
      bay,
      containerIds: [],
      seq: 0,
      status: 'planned',
      releasedAt: null,
      startedAt: null,
      completedAt: null,
    }
    state.workPackages[pkg.id] = pkg
    return pkg
  }
  // grouped load stowage (#431): a load package is one profile band, so the profile is a cut too, and each band's
  // slots are made contiguous in the load sequence (lower band first, 0.69.0)
  const byProfile = loadStowageOf(ctx.config) === 'grouped'
  const profileOf = (s: VesselSlotState): string | null => {
    const c = byProfile && !s.emptyReq && s.plannedContainerId ? state.containers[s.plannedContainerId] : undefined
    return c ? profileOfContainer(c) : null
  }
  if (byProfile) load = bandSequence(load, (s) => (s.emptyReq ? `E${s.emptyReq.index}` : (profileOf(s) ?? '')))
  /** Group consecutive slots of the same bay section (and empties requirement; for grouped loads, profile) into packages. */
  const add = (kind: 'discharge' | 'load', group: typeof slots): WorkPackage[] => {
    const made: WorkPackage[] = []
    let current: WorkPackage | null = null
    let currentProfile: string | null = null
    for (const s of group) {
      // a shared cell's `emptyReq` is its load booking: a discharge package never reads it (#203)
      const req = kind === 'load' ? s.emptyReq : undefined
      const profile = kind === 'load' ? profileOf(s) : null
      if (
        !current ||
        current.bay !== s.bay ||
        current.section !== section(s.deck) ||
        (current.emptyReq?.index ?? -1) !== (req?.index ?? -1) ||
        profile !== currentProfile
      ) {
        currentProfile = profile
        current = make(kind, s.bay, section(s.deck))
        if (req)
          current.emptyReq = { index: req.index, size: req.size, line: req.line, isoType: req.isoType, count: 0, slotIds: [], stage: 'pending' }
        made.push(current)
      }
      if (current.emptyReq) {
        current.emptyReq.count++
        current.emptyReq.slotIds.push(s.id)
      } else current.containerIds.push((kind === 'discharge' ? s.containerId : s.plannedContainerId) as string)
    }
    return made
  }
  const dischargePkgs = add('discharge', discharge)
  const loadPkgs = add('load', load)
  recordLoadStowage(state, vesselId, loadPkgs, isLoadSlot)
  let ordered = [...dischargePkgs, ...loadPkgs]
  if (hatchActive(ctx)) {
    // hatch covers: bay by bay, deck discharge → remove → hold discharge → hold load → replace → deck load
    const spec = vesselClass(state.vessels[vesselId].sizeClass)
    const holdWork = new Set<string>()
    for (const s of slots)
      if (!s.deck && ((s.purpose === 'discharge' && s.containerId !== null) || (loadActive(state) && isLoadSlot(s))))
        holdWork.add(`${s.bay}:${hatchPanelOfRow(spec, s.row)}`)
    const opening = openingPanels(ctx, vesselId, bays, (bay, row) => holdWork.has(`${bay}:${hatchPanelOfRow(spec, row)}`))
    const hatchOf = (kind: 'hatch-remove' | 'hatch-replace', bay: number) =>
      opening
        .filter((p) => p.bay === bay)
        .sort((a, b) => (kind === 'hatch-remove' ? a.index - b.index : b.index - a.index))
        .map((p) => {
          const pkg = make(kind, bay, 'deck')
          pkg.hatchPanelId = p.id
          return pkg
        })
    ordered = []
    for (const bay of [...bays].sort((a, b) => a - b)) {
      const of = (list: WorkPackage[], sec: 'deck' | 'hold') => list.filter((p) => p.bay === bay && p.section === sec)
      ordered.push(
        ...of(dischargePkgs, 'deck'),
        ...hatchOf('hatch-remove', bay),
        ...of(dischargePkgs, 'hold'),
        ...of(loadPkgs, 'hold'),
        ...hatchOf('hatch-replace', bay),
        ...of(loadPkgs, 'deck'),
      )
    }
  }
  ordered.forEach((p, i) => (p.seq = i))
  return ordered
}

/** The vessel's packages that no crane has yet, in creation order. */
export function unassignedPackages(state: SimState, vesselId: string): WorkPackage[] {
  return Object.values(state.workPackages)
    .filter((p) => p.vesselId === vesselId && p.stsId === '')
    .sort((a, b) => a.seq - b.seq)
}

/**
 * Give a crane its bays' packages in the plan's order: the package's crane and its place in that crane's sequence;
 * with hatch covers the crane's opening panels are marked and their deck boxes counted (as before #355, per crane).
 */
export function assignPackages(ctx: EngineContext, sts: StsState, vesselId: string, bays: number[], packageIds: string[]): void {
  const { state } = ctx
  sts.activePackageId = null
  sts.packageIds = [...packageIds]
  packageIds.forEach((id, i) => {
    const p = state.workPackages[id]
    p.stsId = sts.id
    p.seq = i
  })
  if (hatchActive(ctx)) {
    const panels = packageIds
      .map((id) => state.workPackages[id])
      .filter((p) => p.kind === 'hatch-remove' && p.hatchPanelId)
      .map((p) => state.hatchPanels[p.hatchPanelId as string])
      .sort((a, b) => a.bay - b.bay || a.index - b.index)
    prepareHatches(ctx, vesselId, bays, panels)
  }
}

/** Ask the release decision for the crane, unless a request is pending. */
export function askRelease(ctx: EngineContext, sts: StsState): void {
  if (sts.releasing || !sts.vesselId) return
  const { state } = ctx
  const packages = packagesOf(state, sts)
  if (packages.every((p) => p.status === 'complete')) return
  sts.releasing = true
  ctx.requestDecision(
    'workPackageRelease',
    {
      stsId: sts.id,
      vesselId: sts.vesselId,
      k: releaseAhead(ctx),
      packages: packages.map((p) => ({
        packageId: p.id,
        kind: p.kind,
        section: p.section,
        bay: p.bay,
        moves: packageMoves(p),
        status: p.status,
      })),
    },
    { equipment: [sts.id], vessels: [sts.vesselId] },
  )
}

/** Mark a package released and report it. */
function releasePackage(ctx: EngineContext, sts: StsState, pkg: WorkPackage, at: number): void {
  const { state } = ctx
  pkg.status = 'released'
  pkg.releasedAt = at
  state.kpis.workPackages.released++
  ctx.schedule('WorkPackageReleased', at, { equipment: [sts.id], vessels: [pkg.vesselId] }, {
    packageId: pkg.id,
    stsId: sts.id,
    vesselId: pkg.vesselId,
    kind: pkg.kind,
    section: pkg.section,
    bay: pkg.bay,
    moves: packageMoves(pkg),
    ahead: packagesOf(state, sts).filter((p) => p.status === 'released').length - 1,
  })
}

/** Where the crane stands in its package sequence. */
export type PackageStep = 'ready' | 'waiting' | 'done'

/**
 * Make sure the crane has boxes to work: complete the active package when its
 * boxes are all done, then start the next released one. `waiting` = the next
 * package is not released yet (the release decision is asked); `done` = every
 * package is complete.
 */
export function prepareNextPackage(ctx: EngineContext, sts: StsState, at: number): PackageStep {
  const { state } = ctx
  if (sts.workQueue.length > 0 || sts.hatchJob) return 'ready'
  if (sts.activePackageId) {
    const done = state.workPackages[sts.activePackageId]
    done.status = 'complete'
    done.completedAt = at
    state.kpis.workPackages.completed++
    sts.activePackageId = null
    ctx.schedule('WorkPackageCompleted', at, { equipment: [sts.id], vessels: [done.vesselId] }, {
      packageId: done.id,
      stsId: sts.id,
      vesselId: done.vesselId,
      kind: done.kind,
      moves: packageMoves(done),
      durationS: Math.round((at - (done.startedAt ?? at)) * 1000) / 1000,
    })
    pumpLoadPrep(ctx) // the crane may have finished its discharge: load preparation can start
  }
  let next = packagesOf(state, sts).find((p) => p.status !== 'complete')
  const other = next && ctx.config.quay.workAroundNeighbours ? takeOtherBay(ctx, sts, next) : null
  if (other) {
    next = other
    if (next.status === 'planned') releasePackage(ctx, sts, next, at)
  }
  if (!next) {
    // the crane is through, but the vessel may not leave while a panel it replaced is not secured yet
    const open = hatchOpenPanel(ctx, sts)
    if (open) {
      waitForHatch(ctx, sts, open, 'securing', at)
      return 'waiting'
    }
    return 'done'
  }
  if (next.status === 'planned') {
    askRelease(ctx, sts)
    return 'waiting'
  }
  if (next.emptyReq && next.emptyReq.stage !== 'allocated') return 'waiting' // released, but its empties are not allocated yet
  if (next.kind === 'load' && next.section === 'deck') {
    // deck boxes go onto a closed hatch: the crane waits until the bay's replaced panels are secured
    const blocker = hatchBlocker(ctx, next)
    if (blocker) {
      waitForHatch(ctx, sts, blocker, 'securing', at)
      return 'waiting'
    }
  }
  next.status = 'active'
  next.startedAt = at
  sts.activePackageId = next.id
  sts.workQueue = [...next.containerIds]
  if (next.hatchPanelId) sts.hatchJob = startHatchJob(ctx, next)
  const lead = at - (next.releasedAt ?? at)
  const k = state.kpis.workPackages
  k.started++
  k.leadTimeSumS += lead
  k.leadTimeMaxS = Math.max(k.leadTimeMaxS, lead)
  ctx.schedule('WorkPackageStarted', at, { equipment: [sts.id], vessels: [next.vesselId] }, {
    packageId: next.id,
    stsId: sts.id,
    vesselId: next.vesselId,
    kind: next.kind,
    moves: packageMoves(next),
    leadTimeS: Math.round(lead * 1000) / 1000,
  })
  return 'ready'
}

/** Create the load orders of a package's boxes (load sequence continues over the crane's load packages). */
export function createLoadOrders(state: SimState, pkg: WorkPackage): void {
  const sts = state.sts[pkg.stsId]
  const before = packagesOf(state, sts)
    .filter((p) => p.kind === 'load' && p.seq < pkg.seq)
    .reduce((n, p) => n + packageMoves(p), 0)
  const slotOf = new Map(
    Object.values(state.vesselSlots)
      .filter((s) => s.vesselId === pkg.vesselId && s.bay === pkg.bay && s.plannedContainerId)
      .map((s) => [s.plannedContainerId, s.id]),
  )
  pkg.containerIds.forEach((containerId, i) => {
    state.loadOrders[containerId] = {
      containerId,
      vesselId: pkg.vesselId,
      stsId: sts.id,
      packageId: pkg.id,
      slotId: slotOf.get(containerId) as string,
      seq: before + i,
      stage: 'released',
      groundPositionId: null,
    }
  })
}

export const workPackageReactors: ReactorMap = {
  WorkPackageStarted: (e, ctx) => askRelease(ctx, ctx.state.sts[e.payload.stsId]),
  WorkPackageCompleted: (e, ctx) => {
    maybeReplan(ctx, e.payload.vesselId) // v1 policy: keep the plan
    askRelease(ctx, ctx.state.sts[e.payload.stsId])
  },

  DecisionResolved: (e, ctx) => {
    if (e.payload.decisionPoint !== 'workPackageRelease') return
    const { state } = ctx
    const { request, reply } = e.payload
    const sts = state.sts[request.stsId]
    sts.releasing = false
    for (const id of reply.packageIds) {
      const pkg = state.workPackages[id]
      if (!pkg || pkg.stsId !== sts.id) throw new Error(`workPackageRelease: ${id} is not a package of ${sts.id}`)
      if (pkg.status !== 'planned') throw new Error(`workPackageRelease: ${id} is already ${pkg.status}`)
    }
    const packages = packagesOf(state, sts)
    const fresh: WorkPackage[] = []
    for (const id of reply.packageIds) {
      const pkg = state.workPackages[id]
      pkg.status = 'released'
      pkg.releasedAt = e.t
      fresh.push(pkg)
    }
    // released packages waiting behind the one being worked (the next one is "being worked" while the crane is between packages)
    const ahead = () =>
      Math.max(0, packages.filter((p) => p.status === 'released').length - (sts.activePackageId ? 0 : 1))
    const open = packages.filter((p) => p.status === 'released' || p.status === 'active').length
    if (open === 0 && packages.some((p) => p.status === 'planned'))
      throw new Error(`workPackageRelease for ${sts.id} released nothing while the crane has no package to work`)
    for (const pkg of fresh) {
      state.kpis.workPackages.released++
      if (pkg.kind === 'load' && !pkg.emptyReq) createLoadOrders(state, pkg)
      ctx.schedule('WorkPackageReleased', e.t, { equipment: [sts.id], vessels: [pkg.vesselId] }, {
        packageId: pkg.id,
        stsId: sts.id,
        vesselId: pkg.vesselId,
        kind: pkg.kind,
        section: pkg.section,
        bay: pkg.bay,
        moves: packageMoves(pkg),
        ahead: ahead(),
      })
      if (pkg.emptyReq) raiseEmptiesRequired(ctx, pkg)
    }
    if (sts.vesselId && sts.status === 'idle' && !sts.activePackageId) continueWork(ctx, sts, e.t)
    pumpLoadPrep(ctx)
  },
}
