/**
 * 2D plan of a scenario (TT-15): the setup dialog's live preview. Pure; built from
 * the same engine geometry the 3D scene uses (`blockSpecs`, the lane and landside
 * graphs), so positions match the 3D layout by construction (and a test checks
 * them against `SceneModel`). Plan coordinates are scene metres: X along the quay,
 * Z from the quay edge (0) towards the yard, the sea at negative Z.
 */
import { BAY_PITCH_M, blockSpecs, ROW_PITCH_M, stacksEndZ, hasLandside, landCarrierGraphOf, landsideGraphOf, railLayoutOf, transferStallLayout, wtpPadLayout, apronLayout, lastPadRowZ, ROAD_HALF_WIDTH_M, trackPoint } from '../engine'
import { gateClusters } from './infrastructureLayout'
import type { ScenarioConfig } from '../scenario/types'

export interface PlanRect {
  x0: number
  x1: number
  z0: number
  z1: number
}

export interface PlanModel {
  quay: PlanRect
  /** Gantry centres on the STS rail. */
  sts: { id: string; x: number; z: number }[]
  /** Yard blocks: the stacks and the WTP pad row. */
  blocks: { id: string; x: number; stacks: PlanRect; pads: PlanRect }[]
  /** Where trucks stand: the transfer stalls at the landside end of each block, or the truck places beside the gate (#577). */
  stalls: { id: string; x: number; z: number }[]
  /** Gate cluster (lanes) and the landside road span; null without a landside. `wayOut`: the outbound lanes where they stand apart from the inbound ones (#601). */
  gate: { lanes: PlanRect; wayOut: PlanRect | null; /** One stretch, and one more after each step. */ roads: PlanRect[] } | null
  /** The road of the shuttle carriers that serve trucks (#577), null where trucks drive to the blocks. */
  carrierRoad: PlanRect | null
  /** The train at its place (#564), or all tracks under rail gantries (#602), turned about a point; null where none come. */
  train: (PlanRect & { turn?: { deg: number; x: number; z: number } }) | null
  /** Everything drawn, for scaling. */
  bounds: PlanRect
}

/** Z of the STS rail: the quay edge plus the crane's waterside gauge. */
const STS_RAIL_Z = 0
const SEA_M = 40

const union = (rects: PlanRect[]): PlanRect => ({
  x0: Math.min(...rects.map((r) => r.x0)),
  x1: Math.max(...rects.map((r) => r.x1)),
  z0: Math.min(...rects.map((r) => r.z0)),
  z1: Math.max(...rects.map((r) => r.z1)),
})

export function planOf(config: ScenarioConfig): PlanModel {
  const quay: PlanRect = { x0: 0, x1: config.quay.lengthM, z0: -SEA_M, z1: 0 }
  const apron = apronLayout(config)
  const specs = blockSpecs(config)
  const pads = wtpPadLayout(config)
  const blocks = specs.map((b) => {
    const halfW = (b.rows * ROW_PITCH_M) / 2
    const padXs = pads.filter((p) => p.blockId === b.id).map((p) => p.x)
    return {
      id: b.id,
      x: b.x,
      stacks: { x0: b.x - halfW, x1: b.x + halfW, z0: b.firstBayZ - BAY_PITCH_M / 2, z1: stacksEndZ(b) },
      pads: { x0: Math.min(b.x - halfW, ...padXs), x1: Math.max(b.x + halfW, ...padXs), z0: apron.wtpZ - 3, z1: lastPadRowZ(apron) + 3 },
    }
  })
  const beside = landCarrierGraphOf(config)
  const stalls = (beside ? beside.places : specs.flatMap(transferStallLayout)).map((s) => ({ id: s.id, x: s.x, z: s.z }))
  let gate: PlanModel['gate'] = null
  if (hasLandside(config)) {
    const g = landsideGraphOf(config)
    const [lanes, wayOut] = gateClusters(g).map((slots) => ({ x0: slots[0].x - 1.8, x1: slots[slots.length - 1].x + 1.8, z0: g.gate.kioskZ - 6, z1: g.gate.kioskZ + 6 }))
    gate = {
      lanes,
      wayOut: wayOut ?? null,
      // one road is as wide as it is drawn; two are the ground between their centre lines
      roads: g.stretches.map((s, i) => {
        const [from, to] = [i === 0 ? g.gate.westX : s.inX, g.stretches[i + 1]?.inX ?? g.gate.eastX]
        const half = g.farExit ? ROAD_HALF_WIDTH_M : 0
        return { x0: Math.min(from, to), x1: Math.max(from, to), z0: s.roadInZ - half, z1: s.roadOutZ + half }
      }),
    }
  }
  const sts = config.sts.map((s) => ({ id: s.id, x: s.gantryX, z: STS_RAIL_Z }))
  const all: PlanRect[] = [quay, ...blocks.flatMap((b) => [b.stacks, b.pads])]
  if (gate) all.push(gate.lanes, ...gate.roads, ...(gate.wayOut ? [gate.wayOut] : []))
  const carrierRoad = beside && { x0: beside.road.x0, x1: beside.road.x1, z0: beside.road.westboundZ, z1: beside.road.eastboundZ }
  if (carrierRoad) all.push(carrierRoad)
  const rail = railLayoutOf(config)
  const yard = rail?.gantries
  const train: PlanModel['train'] = rail && { x0: rail.trainX0, x1: rail.trainX0 + rail.trainM, z0: rail.trackZ - 1.6, z1: (yard ? rail.tracksZ[rail.tracksZ.length - 1] : rail.trackZ) + 1.6 }
  if (train && yard) {
    train.turn = { deg: yard.turnDeg * yard.towardsGate, x: yard.x, z: yard.z }
    const corners = [train.x0, train.x1].flatMap((x) => [train.z0, train.z1].map((z) => trackPoint(yard, x, z)))
    all.push(...corners.map(({ x, z }) => ({ x0: x, x1: x, z0: z, z1: z })))
  } else if (train) all.push(train)
  return { quay, sts, blocks, stalls, gate, carrierRoad, train, bounds: union(all) }
}
