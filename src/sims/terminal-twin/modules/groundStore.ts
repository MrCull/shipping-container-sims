/**
 * Boxes and trailers standing on a terminal's spare ground, as scenery: the simulation does not know them. Where they stand is
 * the terminal's (`TerminalScenery.groundStore`); this module says what ground is free and what such a store holds. The
 * boxes are drawn by the scene's own `ContainerInstancer` and the trailers by the landside lot's mesh, so neither adds a draw call.
 */
import { ascSpanM } from '../engine'
import type { ParkedTrailer, Rect } from './landsideLot'
import type { SceneModel } from './sceneModel'
import type { ContainerSize } from '../scenario/types'

/** Flat grey of these boxes while a Colour by mode is on: no legend uses it, so they are not taken for the simulation's boxes. */
export const STORED_BOX_TINT = 0x8b8f93

export interface StoredBox {
  /** ISO 6346 number, never one of the simulation's. */
  id: string
  line: string
  /** Livery atlas tile it is painted in. */
  livery: number
  size: ContainerSize
  /** Centre (m) and rotation about +Y (rad, 0 = length along x). */
  x: number
  y: number
  z: number
  yaw: number
  /** Stands among others, whose touching sides hide each other. */
  stacked: boolean
}

export interface GroundStore {
  boxes: StoredBox[]
  trailers: ParkedTrailer[]
  /** Painted bay lines. */
  lines: Rect[]
}

/** The ground beside the yard, as the scenario's layout leaves it. */
export interface GroundSite {
  /** Outer edge of the first yard block (x, m), its cranes included, and where the blocks begin, handover pads included (z, m). */
  yardX: number
  yardZ0: number
  /** The truck road along the landside end of the blocks (z, m). */
  roadZ: number
  /** The terminal's landward end: the gate queue's far end (z, m). */
  landZ: number
  /** How far inland shuttles drive or park between two x (z, m); 0 where they never do. */
  shuttlesTo(x0: number, x1: number): number
  /** Shipping lines of the yard's boxes, one entry a box, so that picking one at random gives the yard's mix. */
  lines: readonly string[]
}

/** Null without a yard or a gate: nothing then says where the ground is free. */
export function groundSiteOf(model: SceneModel): GroundSite | null {
  const { blockList, landside, graph } = model
  if (blockList.length === 0 || !landside) return null
  const first = blockList.reduce((a, b) => (b.x < a.x ? b : a))
  const nodes = Object.values(graph.nodes)
  return {
    yardX: first.x - ascSpanM(first.rows) / 2,
    yardZ0: first.wtpZ,
    roadZ: landside.gate.roadInZ,
    landZ: landside.gate.spawnZ,
    shuttlesTo: (x0, x1) => nodes.reduce((far, n) => (n.x > x0 && n.x < x1 ? Math.max(far, n.z) : far), 0),
    lines: model.containerIds.flatMap((id) => model.containerLine[id] ?? []),
  }
}
