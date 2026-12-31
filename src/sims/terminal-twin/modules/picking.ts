/**
 * 3D picking (TT-18): pure maths over the SceneModel, no Three.js.
 *
 * Every selectable thing has an oriented bounding box (`entityBounds`; also
 * what the selection outline draws). A click ray picks the nearest container
 * it hits; if it hits none, the nearest equipment or vessel box. Containers
 * win because crane and hull boxes enclose the boxes they carry.
 */
import { EQUIPMENT_KINDS } from './equipmentKinds'
import { gateClusters } from './infrastructureLayout'
import { CONTAINER_DIMS, type SceneModel, type Vec3 } from './sceneModel'

export interface Ray {
  origin: Vec3
  dir: Vec3
}

/** Centre, full extents (X, Y, Z before yaw) and yaw about Y of a pickable thing. */
export interface EntityBounds extends Vec3 {
  sx: number
  sy: number
  sz: number
  yaw: number
}

const SELECT_MARGIN_M = 0.6

/** The bounding box of a container or a registered equipment kind at `time`; null if it is not in the scene. */
export function entityBounds(model: SceneModel, id: string, time: number): EntityBounds | null {
  const size = model.containerSize[id]
  if (size) {
    const pose = model.containerPose(id, time)
    if (!pose) return null
    const d = CONTAINER_DIMS[size]
    return { x: pose.x, y: pose.y, z: pose.z, sx: d.length + SELECT_MARGIN_M, sy: d.height + SELECT_MARGIN_M, sz: d.width + SELECT_MARGIN_M, yaw: pose.yaw }
  }
  for (const def of EQUIPMENT_KINDS) if (def.ids(model).includes(id)) return def.bounds(model, id, time)
  return null
}

/** Distance along the ray to the box less `margin` off its extents, or null on a miss (slab test in the box's own frame). */
function rayBox(ray: Ray, b: EntityBounds, margin = 0): number | null {
  const cos = Math.cos(b.yaw)
  const sin = Math.sin(b.yaw)
  // World → box frame: translate, then rotate by -yaw about Y.
  const local = (x: number, z: number): [number, number] => [x * cos - z * sin, x * sin + z * cos]
  const [ox, oz] = local(ray.origin.x - b.x, ray.origin.z - b.z)
  const [dx, dz] = local(ray.dir.x, ray.dir.z)
  const o = [ox, ray.origin.y - b.y, oz]
  const d = [dx, ray.dir.y, dz]
  const half = [(b.sx - margin) / 2, (b.sy - margin) / 2, (b.sz - margin) / 2]
  let near = 0
  let far = Infinity
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-12) {
      if (Math.abs(o[i]) > half[i]) return null
      continue
    }
    let t0 = (-half[i] - o[i]) / d[i]
    let t1 = (half[i] - o[i]) / d[i]
    if (t0 > t1) [t0, t1] = [t1, t0]
    near = Math.max(near, t0)
    far = Math.min(far, t1)
    if (near > far) return null
  }
  return near
}

/**
 * Distance along the ray (its `dir` a unit vector) to the nearest container face at `time`, or null. The faces are the
 * real ones, without the picking margin; a box the ray starts inside does not count.
 */
export function containerSurface(model: SceneModel, time: number, ray: Ray): number | null {
  let best: number | null = null
  for (const id of model.containerIds) {
    const b = entityBounds(model, id, time)
    if (!b) continue
    const dist = rayBox(ray, b, SELECT_MARGIN_M)
    if (dist !== null && dist > 0 && (best === null || dist < best)) best = dist
  }
  return best
}

/** Gatehouse boxes (m), as the gate modules draw them: the control office, and the canopy over the kiosk row. */
const GATE_OFFICE = { sx: 6, sy: 5.6, sz: 12, westM: 14 }
const GATE_CANOPY = { y: 5.5, sy: 1.6, sz: 12 }
const GATE_KIOSK = { sx: 1.8, sy: 4.7, sz: 5 }

/**
 * What counts as clicking the gatehouse: the control office, the canopy and the kiosks on the islands (not the open lanes,
 * so a truck under the canopy stays clickable from the side). Empty without a landside.
 */
export function gatehouseBounds(model: SceneModel): EntityBounds[] {
  const g = model.landside
  if (!g) return []
  const z = g.gate.kioskZ
  const gates = gateClusters(g).flatMap((slots): EntityBounds[] => {
    const x0 = slots[0].x - slots[0].widthM / 2
    const last = slots[slots.length - 1]
    const x1 = last.x + last.widthM / 2
    const kiosks = slots.slice(1).map((s, i) => {
      const prev = slots[i]
      return { x: (prev.x + prev.widthM / 2 + s.x - s.widthM / 2) / 2, y: GATE_KIOSK.sy / 2, z, sx: GATE_KIOSK.sx, sy: GATE_KIOSK.sy, sz: GATE_KIOSK.sz, yaw: 0 }
    })
    return [{ x: (x0 + x1) / 2, y: GATE_CANOPY.y, z, sx: x1 - x0, sy: GATE_CANOPY.sy, sz: GATE_CANOPY.sz, yaw: 0 }, ...kiosks]
  })
  return [
    { x: g.gate.westX - GATE_OFFICE.westM * g.dir, y: GATE_OFFICE.sy / 2, z, sx: GATE_OFFICE.sx, sy: GATE_OFFICE.sy, sz: GATE_OFFICE.sz, yaw: 0 },
    ...gates,
  ]
}

/** Distance along the ray to the gatehouse, or null. */
export function gatehouseSurface(model: SceneModel, ray: Ray): number | null {
  let best: number | null = null
  for (const b of gatehouseBounds(model)) {
    const dist = rayBox(ray, b)
    if (dist !== null && (best === null || dist < best)) best = dist
  }
  return best
}

/** Whether a click along the ray lands on the gatehouse: it is hit, and nothing pickable (`picked`) stands in front. */
export function picksGatehouse(model: SceneModel, time: number, ray: Ray, picked: string | null): boolean {
  const gate = gatehouseSurface(model, ray)
  if (gate === null) return false
  const front = picked === null ? null : entitySurface(model, picked, time, ray)
  return front === null || gate < front
}

/** Distance along the ray to an entity's box (0 when the ray starts inside it), or null when it misses. */
export function entitySurface(model: SceneModel, id: string, time: number, ray: Ray): number | null {
  const b = entityBounds(model, id, time)
  return b && rayBox(ray, b)
}

/** The id under the ray at `time`, or null. */
export function pickEntity(model: SceneModel, time: number, ray: Ray): string | null {
  let best: { id: string; dist: number } | null = null
  for (const id of model.containerIds) {
    const b = entityBounds(model, id, time)
    const dist = b && rayBox(ray, b)
    if (dist !== null && dist !== undefined && (!best || dist < best.dist)) best = { id, dist }
  }
  if (best) return best.id
  // Hatch panels (TT-R10) lie inside the vessel's box and hang inside the STS's, so they win over equipment like containers do.
  for (const id of model.hatchPanelIds) {
    const b = entityBounds(model, id, time)
    const dist = b && rayBox(ray, b)
    if (dist !== null && dist !== undefined && (!best || dist < best.dist)) best = { id, dist }
  }
  if (best) return best.id
  for (const id of EQUIPMENT_KINDS.flatMap((def) => def.ids(model))) {
    const b = entityBounds(model, id, time)
    const dist = b && rayBox(ray, b)
    if (dist !== null && dist !== undefined && (!best || dist < best.dist)) best = { id, dist }
  }
  return best?.id ?? null
}
