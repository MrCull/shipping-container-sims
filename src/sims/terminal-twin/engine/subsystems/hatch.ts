/**
 * Hatch covers (TT-R09): STS cranes remove and replace the hatch panels of a bay when its hold has work.
 *
 * Work order within a bay (`workPackages.ts`): deck discharge → `hatch-remove` per panel that has hold work under it →
 * hold discharge → hold load → `hatch-replace` per panel (last removed first) → deck load.
 *
 *   deck boxes above a panel gone → [a lashing team free] → [lashing delay] → HatchLashingReleased (panel `unsecured`)
 *   hatch-remove:  StsHatchStarted (rail, gantry, trolley, hoist, lock) → HatchLifted (`lifted`)
 *                  → (hoist, gantry to the laydown bay, trolley, down, unlock) → HatchSetInLaydown (`in-laydown`)
 *   hatch-replace: StsHatchStarted → HatchLifted (from the laydown) → HatchReplaced (`replaced`) → [secure delay]
 *                  → HatchSecured (`secured`)
 *
 * Panels are not containers: they never take custody, never occupy yard slots and are never counted as moves. The
 * crane idles (`StsWaitingForHatch`) for a lashing release before a removal and for securing before a deck load.
 * With `hatch.lashingTeams` both kinds of work first wait for a free team of the vessel (`../lashing.ts`).
 * A hatch move takes the hatch cycle time (default 240 s): the motion is planned like a box move and the remainder is
 * handling time (hooking up the cover spreader), split over the lock and the unlock.
 */
import type { EngineContext, ReactorMap } from '../context'
import type { MotionSegment } from '../kinematics'
import { stsSafeHoist, type LashingWork, type HatchJob, type HatchPanelState, type HatchKpiCounters, type StsState, type WorkPackage } from '../state'
import {
  hatchEnabled,
  hatchSettings,
  laydownCentreZ,
  laydownSites,
  laydownTopY,
  type HatchSettings,
} from '../hatch'
import { craneWaitEnds, finishLashing, measured, requestLashing } from '../lashing'
import { hatchPanelId, hatchPanelOfRow, vesselClass } from '../../scenario/vesselClasses'
import { canLowerAt, clearBetween, passSuperstructure } from './boom'
import { continueWork, gantryStopped, stsKinematics, variation, wakeQuayRail } from './quay'
import { neighbourBaysNear } from './neighbourBays'
import { isInstant, planSequence } from './stsMotion'
import { countStraddleWait, gantryStart, inRailReach, railReach, releaseRail, reserveRail } from './rail'

/** Hatch covers apply when enabled in the scenario and the quay subsystem runs. */
export const hatchActive = (ctx: EngineContext): boolean => hatchEnabled(ctx.config) && ctx.state.subsystems.quay !== 'off'

/** Hatch settings of the vessel of a panel. */
function settingsOf(ctx: EngineContext, panel: HatchPanelState): HatchSettings {
  return hatchSettings(ctx.config, ctx.state.vessels[panel.vesselId].sizeClass)
}

/** Lashing and securing are crew work; the instant quay mode takes them to zero with every crane time. */
const delayS = (ctx: EngineContext, s: number): number => (isInstant(ctx) ? 0 : s)

/** Ask for a lashing team for a panel (#661): the work starts now, or when one of a limited number of teams is free. */
function startLashing(ctx: EngineContext, panel: HatchPanelState, work: LashingWork): void {
  const { lashingReleaseS, lashingSecureS } = settingsOf(ctx, panel)
  const durationS = delayS(ctx, work === 'release' ? lashingReleaseS : lashingSecureS)
  const teams = ctx.config.hatch?.lashingTeams
  if (teams === undefined || requestLashing(ctx.state, teams, panel.vesselId, { panelId: panel.id, work, cycle: panel.cycles, durationS }))
    lash(ctx, panel, work, durationS)
}

/** A team is at work on the panel: schedule the end. */
function lash(ctx: EngineContext, panel: HatchPanelState, work: LashingWork, durationS: number): void {
  ctx.schedule(work === 'release' ? 'HatchLashingReleased' : 'HatchSecured', ctx.state.now + durationS, { vessels: [panel.vesselId], equipment: [panel.id] }, {
    vesselId: panel.vesselId,
    bay: panel.bay,
    panelId: panel.id,
    delayS: durationS,
  })
}

/** The work on a panel ended: a limited team goes on with the next panel that waits, at this same time. */
function endLashing(ctx: EngineContext, panel: HatchPanelState, work: LashingWork, durationS: number): void {
  if (ctx.config.hatch?.lashingTeams === undefined) return
  const next = finishLashing(ctx.state, panel.vesselId, panel.id, work, durationS)
  if (next) lash(ctx, ctx.state.hatchPanels[next.panelId], next.work, next.durationS)
}

/** The panel above a row of a bay, or undefined when the vessel has no panels (hatch covers off). */
export function panelAbove(ctx: EngineContext, vesselId: string, bay: number, row: number): HatchPanelState | undefined {
  const spec = vesselClass(ctx.state.vessels[vesselId].sizeClass)
  return ctx.state.hatchPanels[hatchPanelId(vesselId, bay, hatchPanelOfRow(spec, row))]
}

/** Panels of a bay in index order (those that exist). */
export function panelsOfBay(ctx: EngineContext, vesselId: string, bay: number): HatchPanelState[] {
  const spec = vesselClass(ctx.state.vessels[vesselId].sizeClass)
  const out: HatchPanelState[] = []
  for (let i = 0; i < spec.hatch.panels; i++) {
    const p = ctx.state.hatchPanels[hatchPanelId(vesselId, bay, i)]
    if (p) out.push(p)
  }
  return out
}

/** The hatch KPI counters (created with the first hatch move). */
function hatchTotals(ctx: EngineContext): HatchKpiCounters {
  return (ctx.state.kpis.hatch ??= { removes: 0, replaces: 0, stsTimeS: 0, waitS: 0, perSts: {} })
}

function hatchKpi(ctx: EngineContext, stsId: string): HatchKpiCounters['perSts'][string] {
  return (hatchTotals(ctx).perSts[stsId] ??= { moves: 0, timeS: 0, waitS: 0 })
}

/** The panels of the crane's bays that have hold work under them (they open), computed from the bay plan. */
export function openingPanels(ctx: EngineContext, vesselId: string, bays: number[], holdWork: (bay: number, row: number) => boolean): HatchPanelState[] {
  const out: HatchPanelState[] = []
  for (const bay of bays) {
    for (const panel of panelsOfBay(ctx, vesselId, bay)) {
      let work = false
      for (let r = panel.rowFrom; r < panel.rowTo && !work; r++) work = holdWork(bay, r)
      if (work) out.push(panel)
    }
  }
  return out
}

/** Mark the panels that will open, count the deck boxes on them, and start the lashing release of those already clear. */
export function prepareHatches(ctx: EngineContext, vesselId: string, bays: number[], panels: HatchPanelState[]): void {
  const { state } = ctx
  const spec = vesselClass(state.vessels[vesselId].sizeClass)
  const inBays = new Set(bays)
  for (const slot of Object.values(state.vesselSlots)) {
    if (slot.vesselId !== vesselId || !slot.deck || !slot.containerId || !inBays.has(slot.bay)) continue
    const panel = state.hatchPanels[hatchPanelId(vesselId, slot.bay, hatchPanelOfRow(spec, slot.row))]
    if (panel) panel.deckBoxes++
  }
  for (const panel of panels) {
    panel.opens = true
    maybeReleaseLashing(ctx, panel)
  }
}

/** Start the lashing release of an opening panel once no deck box stands on it. */
export function maybeReleaseLashing(ctx: EngineContext, panel: HatchPanelState): void {
  if (!panel.opens || panel.lashingScheduled || panel.status !== 'secured' || panel.deckBoxes > 0) return
  panel.lashingScheduled = true
  startLashing(ctx, panel, 'release')
}

/** A deck box left (`-1`) or entered (`+1`) the slot at `bay`/`row`: keep the panel's count and maybe start its release. */
export function deckBoxChanged(ctx: EngineContext, vesselId: string, bay: number, row: number, change: 1 | -1): void {
  if (!ctx.state.vessels[vesselId].hatchPanelIds) return
  const panel = panelAbove(ctx, vesselId, bay, row)
  if (!panel) return
  panel.deckBoxes += change
  if (change < 0) maybeReleaseLashing(ctx, panel)
}

/** An opened (not secured) panel of the bay that blocks a deck load, or null. */
export function hatchBlocker(ctx: EngineContext, pkg: WorkPackage): string | null {
  if (!ctx.state.vessels[pkg.vesselId].hatchPanelIds) return null
  for (const p of panelsOfBay(ctx, pkg.vesselId, pkg.bay)) if (p.status !== 'secured') return p.id
  return null
}

/** A panel of the crane's bays that is not secured (the crane has no work left but must not release the vessel yet), or null. */
export function hatchOpenPanel(ctx: EngineContext, sts: StsState): string | null {
  if (!sts.vesselId || !ctx.state.vessels[sts.vesselId].hatchPanelIds) return null
  for (const bay of sts.bays) for (const p of panelsOfBay(ctx, sts.vesselId, bay)) if (p.status !== 'secured') return p.id
  return null
}

/** Idle the crane until `panelId` is secured; raises StsWaitingForHatch once per wait. */
export function waitForHatch(ctx: EngineContext, sts: StsState, panelId: string, reason: 'lashing' | 'securing', at: number): void {
  sts.status = 'idle'
  if (sts.hatchWaitSince == null) {
    sts.hatchWaitSince = at
    ctx.schedule('StsWaitingForHatch', at, { equipment: [sts.id, panelId], vessels: [sts.vesselId as string] }, {
      stsId: sts.id,
      vesselId: sts.vesselId as string,
      panelId,
      reason,
    })
  }
  if (reason === 'securing') sts.hatchWaitPanel = panelId
}

/**
 * End a crane's hatch wait: add the idle time in the measured period to the KPIs. Call it before clearing what the crane
 * waited for. The wait starts when the crane is free to go on, which can be later than `at`: then it did not wait (#680).
 */
function endWait(ctx: EngineContext, sts: StsState, at: number): void {
  if (sts.hatchWaitSince == null) return
  craneWaitEnds(ctx.state, sts, at)
  const waited = measured(ctx.state, sts.hatchWaitSince, at)
  sts.hatchWaitSince = null
  hatchKpi(ctx, sts.id).waitS += waited
  hatchTotals(ctx).waitS += waited
}

/** Build the job record of a hatch package when the crane starts it. */
export function startHatchJob(ctx: EngineContext, pkg: WorkPackage): HatchJob {
  const panel = ctx.state.hatchPanels[pkg.hatchPanelId as string]
  return {
    panelId: panel.id,
    op: pkg.kind === 'hatch-remove' ? 'remove' : 'replace',
    packageId: pkg.id,
    waiting: false,
    padS: 0,
    siteId: pkg.kind === 'hatch-replace' ? panel.siteId : null,
    startedAt: null,
    target: { vesselId: panel.vesselId, bay: panel.bay, index: panel.index },
  }
}

/**
 * Laydown bay for a panel: the nearest bay to its hatch with room, whose stack holds only panels of the same hatch.
 * Bays inside the crane's `railReach` come first (#365), then those the crane reaches without passing a bridge or funnel
 * with the panel; beside one it could not lower its boom (#568). Then, with
 * `quay.workAroundNeighbours`, those that keep a neighbour out of the fewest bays it still has to work (#563).
 */
function claimLaydown(ctx: EngineContext, panel: HatchPanelState, sts: StsState): string {
  const { state } = ctx
  const limit = settingsOf(ctx, panel).laydownStackLimit
  const reach = railReach(ctx.config, sts.railIndex)
  const outside = (x: number): number => (inRailReach(reach, x) ? 0 : 1)
  const past = (x: number): number => (clearBetween(ctx, sts, panel.home.x, x) ? 0 : 1)
  const near = (x: number): number => (ctx.config.quay.workAroundNeighbours ? neighbourBaysNear(ctx, sts, panel.home.x, x) : 0)
  const sites = laydownSites(ctx.config).filter((s) => canLowerAt(ctx, sts, s.x)).sort(
    (a, b) =>
      outside(a.x) - outside(b.x) || past(a.x) - past(b.x) || near(a.x) - near(b.x) || Math.abs(a.x - panel.home.x) - Math.abs(b.x - panel.home.x) || a.x - b.x,
  )
  const bySite = new Map<string, HatchPanelState[]>()
  for (const p of Object.values(state.hatchPanels)) if (p.siteId) bySite.set(p.siteId, [...(bySite.get(p.siteId) ?? []), p])
  for (const site of sites) {
    const claimed = bySite.get(site.id) ?? []
    if (claimed.length >= limit) continue
    if (claimed.some((p) => p.vesselId !== panel.vesselId || p.bay !== panel.bay)) continue
    panel.siteId = site.id
    return site.id
  }
  throw new Error(`No hatch laydown capacity for ${panel.id} (every laydown bay is full or holds another hatch)`)
}

const siteX = (ctx: EngineContext, siteId: string): number => {
  const site = laydownSites(ctx.config).find((s) => s.id === siteId)
  if (!site) throw new Error(`Unknown hatch laydown bay ${siteId}`)
  return site.x
}

/** Level the next panel takes in a laydown bay (panels set down so far). */
const stackCount = (ctx: EngineContext, siteId: string): number => ctx.state.hatchLaydown[siteId]?.panelIds.length ?? 0

/** Move legs of a hatch move: before the lock and carrying to the destination. */
function legs(ctx: EngineContext, sts: StsState, panel: HatchPanelState, op: 'remove' | 'replace', siteId: string) {
  const { config } = ctx
  const k = stsKinematics(ctx)
  const safe = stsSafeHoist(config, sts.id)
  const sx = siteX(ctx, siteId)
  const lz = laydownCentreZ(config, panel.widthM)
  const count = stackCount(ctx, siteId)
  const leg1 =
    op === 'remove'
      ? [
          { axis: 'hoist' as const, to: safe, profile: k.hoistEmpty },
          { axis: 'gantry' as const, to: panel.home.x, profile: k.gantry },
          { axis: 'trolley' as const, to: panel.home.z, profile: k.trolley },
          { axis: 'hoist' as const, to: panel.home.y, profile: k.hoistEmpty },
        ]
      : [
          { axis: 'hoist' as const, to: safe, profile: k.hoistEmpty },
          { axis: 'gantry' as const, to: sx, profile: k.gantry },
          { axis: 'trolley' as const, to: lz, profile: k.trolley },
          { axis: 'hoist' as const, to: laydownTopY(count), profile: k.hoistEmpty },
        ]
  const leg2 =
    op === 'remove'
      ? [
          { axis: 'hoist' as const, to: safe, profile: k.hoistLoaded },
          { axis: 'gantry' as const, to: sx, profile: k.gantry },
          { axis: 'trolley' as const, to: lz, profile: k.trolley },
          { axis: 'hoist' as const, to: laydownTopY(count + 1), profile: k.hoistLoaded },
        ]
      : [
          { axis: 'hoist' as const, to: safe, profile: k.hoistLoaded },
          { axis: 'gantry' as const, to: panel.home.x, profile: k.gantry },
          { axis: 'trolley' as const, to: panel.home.z, profile: k.trolley },
          { axis: 'hoist' as const, to: panel.home.y, profile: k.hoistLoaded },
        ]
  return { leg1, leg2, sx }
}

/** Handling time (s) added on each side of the carry so a hatch move takes the cycle time (0 in the instant mode). */
function padOf(ctx: EngineContext, sts: StsState, panel: HatchPanelState, op: 'remove' | 'replace', siteId: string): number {
  if (isInstant(ctx)) return 0
  const k = stsKinematics(ctx)
  const { leg1, leg2 } = legs(ctx, sts, panel, op, siteId)
  const dry = { ...sts }
  const a = planSequence(dry, 0, 1, leg1)
  const b = planSequence(dry, a.end, 1, leg2)
  return Math.max(0, (settingsOf(ctx, panel).cycleS - b.end - k.lockS - k.unlockS) / 2)
}

/** A hatch move ends: the crane carries on with its next package (the package completes on the next call). */
function finishMove(ctx: EngineContext, sts: StsState, segments: MotionSegment[], end: number, startedAt: number): void {
  const kpi = ctx.state.kpis.perSts[sts.id]
  kpi.lastMoveEndS = end
  const k = hatchKpi(ctx, sts.id)
  const total = hatchTotals(ctx)
  k.moves++
  k.timeS += end - startedAt
  total.stsTimeS += end - startedAt
  sts.hatchJob = null
  sts.status = 'returning'
  continueWork(ctx, sts, end, segments)
}

export const hatchReactors: ReactorMap = {
  StsHatchStarted: (e, ctx) => {
    const { state, config } = ctx
    const sts = state.sts[e.payload.stsId]
    const job = sts.hatchJob as HatchJob
    const panel = state.hatchPanels[e.payload.panelId]
    const kpi = state.kpis.perSts[sts.id]
    if (job.op === 'remove' && panel.status === 'secured') {
      job.waiting = true
      waitForHatch(ctx, sts, panel.id, 'lashing', e.t)
      return
    }
    job.siteId ??= claimLaydown(ctx, panel, sts)
    if (job.op === 'replace' && state.hatchLaydown[job.siteId]?.panelIds.slice(-1)[0] !== panel.id)
      throw new Error(`${panel.id} is not on top of laydown bay ${job.siteId}`)
    const { leg1, sx } = legs(ctx, sts, panel, job.op, job.siteId)
    const [pickX, setX] = job.op === 'remove' ? [panel.home.x, sx] : [sx, panel.home.x]
    if (gantryStopped(ctx, sts, pickX, e.t) || gantryStopped(ctx, sts, setX, e.t, pickX)) return
    const blockedBy = reserveRail(state, config, sts, pickX, setX)
    if (blockedBy !== null) {
      sts.status = 'waiting-for-rail'
      sts.railTargetX = pickX
      sts.railAlsoX = setX
      kpi.railWaitSince ??= e.t
      ctx.schedule('StsWaitingForRail', e.t, { equipment: [sts.id], vessels: [panel.vesselId] }, {
        stsId: sts.id,
        targetX: sts.railTargetX,
        blockedBy,
      })
      return
    }
    if (kpi.railWaitSince !== null) {
      kpi.railWaitS += e.t - kpi.railWaitSince
      kpi.railWaitSince = null
    }
    endWait(ctx, sts, e.t)
    job.startedAt = e.t
    job.padS = padOf(ctx, sts, panel, job.op, job.siteId)
    kpi.firstMoveStartS ??= e.t
    sts.status = 'moving-to-pick'
    const k = stsKinematics(ctx)
    const { segments, end, gantryWaitS } = planSequence(sts, e.t, variation(ctx, sts.id), passSuperstructure(ctx, sts, leg1), isInstant(ctx), gantryStart(ctx, sts))
    countStraddleWait(ctx, sts, gantryWaitS)
    ctx.schedule('HatchLifted', end + k.lockS + job.padS, { equipment: [sts.id, panel.id], vessels: [panel.vesselId] }, {
      stsId: sts.id,
      vesselId: panel.vesselId,
      panelId: panel.id,
      from: job.op === 'remove' ? 'hatch' : 'laydown',
      weightT: panel.weightT,
      segments,
    })
  },

  StsWaitingForHatch: () => undefined,

  /** Lashing released: a crane waiting to remove the panel goes on. */
  HatchLashingReleased: (e, ctx) => {
    const { state } = ctx
    const panel = state.hatchPanels[e.payload.panelId]
    panel.status = 'unsecured'
    panel.lashingReleasedAt = e.t
    endLashing(ctx, panel, 'release', e.payload.delayS)
    for (const sts of Object.values(state.sts)) {
      if (sts.hatchJob?.panelId !== panel.id || !sts.hatchJob.waiting) continue
      endWait(ctx, sts, e.t)
      sts.hatchJob.waiting = false
      if (sts.status === 'idle') continueWork(ctx, sts, e.t)
    }
  },

  /** Spreader locked on the panel and lifted: carry it to the laydown (removal) or back to its hatch (replacement). */
  HatchLifted: (e, ctx) => {
    const { state } = ctx
    const sts = state.sts[e.payload.stsId]
    const job = sts.hatchJob as HatchJob
    const panel = state.hatchPanels[e.payload.panelId]
    panel.status = 'lifted'
    panel.liftedAt = e.t
    panel.stsId = sts.id
    sts.carryingPanel = panel.id
    if (job.op === 'replace') {
      // off the stack: the next panel below becomes the top
      const site = state.hatchLaydown[job.siteId as string]
      site.panelIds.pop()
    }
    const { leg2 } = legs(ctx, sts, panel, job.op, job.siteId as string)
    const k = stsKinematics(ctx)
    sts.status = 'carrying'
    // the reservation covers both legs, but a straddle planned before it may still have to cross in this one
    const { segments, end, gantryWaitS } = planSequence(sts, e.t, variation(ctx, sts.id), passSuperstructure(ctx, sts, leg2), isInstant(ctx), gantryStart(ctx, sts))
    countStraddleWait(ctx, sts, gantryWaitS)
    const at = end + k.unlockS + job.padS
    if (job.op === 'remove') {
      const level = stackCount(ctx, job.siteId as string)
      ctx.schedule('HatchSetInLaydown', at, { equipment: [sts.id, panel.id], vessels: [panel.vesselId] }, {
        stsId: sts.id,
        vesselId: panel.vesselId,
        panelId: panel.id,
        siteId: job.siteId as string,
        level,
        x: siteX(ctx, job.siteId as string),
        segments,
      })
    } else {
      ctx.schedule('HatchReplaced', at, { equipment: [sts.id, panel.id], vessels: [panel.vesselId] }, {
        stsId: sts.id,
        vesselId: panel.vesselId,
        panelId: panel.id,
        hatch: { ...job.target },
        segments,
      })
    }
  },

  HatchSetInLaydown: (e, ctx) => {
    const { state, config } = ctx
    const sts = state.sts[e.payload.stsId]
    const job = sts.hatchJob as HatchJob
    const panel = state.hatchPanels[e.payload.panelId]
    const site = (state.hatchLaydown[e.payload.siteId] ??= { id: e.payload.siteId, x: e.payload.x, panelIds: [] })
    site.panelIds.push(panel.id)
    panel.status = 'in-laydown'
    panel.siteId = site.id
    panel.level = e.payload.level
    panel.pos = { x: site.x, y: laydownTopY(e.payload.level + 1), z: laydownCentreZ(config, panel.widthM) }
    panel.stsId = null
    sts.carryingPanel = null
    hatchTotals(ctx).removes++
    releaseRail(sts)
    const { segments, end } = planSequence(sts, e.t, variation(ctx, sts.id), [
      { axis: 'hoist', to: stsSafeHoist(config, sts.id), profile: config.kinematics.sts.hoistEmpty },
    ], isInstant(ctx))
    finishMove(ctx, sts, segments, end, job.startedAt ?? e.t)
    wakeQuayRail(ctx)
  },

  HatchReplaced: (e, ctx) => {
    const { state, config } = ctx
    const sts = state.sts[e.payload.stsId]
    const job = sts.hatchJob as HatchJob
    const panel = state.hatchPanels[e.payload.panelId]
    const target = state.hatchPanels[hatchPanelId(e.payload.hatch.vesselId, e.payload.hatch.bay, e.payload.hatch.index)] ?? panel
    panel.status = 'replaced'
    panel.placedOn = { ...e.payload.hatch }
    panel.pos = { ...target.home }
    panel.siteId = null
    panel.level = null
    panel.stsId = null
    sts.carryingPanel = null
    hatchTotals(ctx).replaces++
    releaseRail(sts)
    startLashing(ctx, panel, 'secure')
    const { segments, end } = planSequence(sts, e.t, variation(ctx, sts.id), [
      { axis: 'hoist', to: stsSafeHoist(config, sts.id), profile: config.kinematics.sts.hoistEmpty },
    ], isInstant(ctx))
    finishMove(ctx, sts, segments, end, job.startedAt ?? e.t)
    wakeQuayRail(ctx)
  },

  /** Panel secured: a crane waiting to load deck boxes onto the bay's hatch goes on. */
  HatchSecured: (e, ctx) => {
    const { state } = ctx
    const panel = state.hatchPanels[e.payload.panelId]
    panel.status = 'secured'
    panel.opens = false
    panel.lashingScheduled = false
    panel.lashingReleasedAt = null
    panel.liftedAt = null
    panel.placedOn = null
    panel.cycles++
    endLashing(ctx, panel, 'secure', e.payload.delayS)
    for (const sts of Object.values(state.sts)) {
      if (sts.hatchWaitPanel !== panel.id) continue
      endWait(ctx, sts, e.t)
      sts.hatchWaitPanel = null
      if (sts.status === 'idle') continueWork(ctx, sts, e.t)
    }
  },
}
