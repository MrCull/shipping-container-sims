/**
 * How a vessel sails in to her berth and out again, drawing only: the engine knows when mooring and unmooring start and
 * how long they take, and moves nothing in between. She comes ahead from offshore to a standoff abreast of her berth,
 * is pushed alongside and gets her lines out one by one; on departure the lines come in, she is pulled off the quay and
 * steams away ahead (+X). Under way her bow points along her track; alongside and at anchor it points along +X. Pure functions of sim time, so seeking and rewinding work.
 */
export interface Point2 {
  x: number
  z: number
}

export interface PassagePose extends Point2 {
  /** Share of the mooring lines made fast (0..1); above 0 only alongside. */
  lines: number
  /** Turn about her middle (rad, three.js Y rotation): 0 with the bow along +X, negative towards the quay. */
  yaw: number
}

/** Mooring: share of its time under way, and at most this long (s); the rest is spent putting the lines out. */
const APPROACH_SHARE = 0.6
const APPROACH_MAX_S = 600
/** Unmooring: share of its time taking the lines in, and at most this long (s). Booms take 150 s to clear her first. */
const LET_GO_SHARE = 0.25
const LET_GO_MAX_S = 300
/** Abreast of the berth at this distance off, clear of the vessels moored next to it (the widest is 61.5 m). */
const STANDOFF_Z = -150
/** A vessel that never anchored comes into view this far from her berth. */
const INBOUND: Point2 = { x: -900, z: -700 }
/** How far she has gone when unmooring ends, on top of the standoff. */
const OUTBOUND: Point2 = { x: 900, z: -270 }

const ease = (u: number): number => {
  const c = Math.min(1, Math.max(0, u))
  return c * c * (3 - 2 * c)
}

/** How long after mooring starts she lies alongside: the rest of `mooringS` goes on her lines. */
export const approachS = (mooringS: number): number => Math.min(APPROACH_SHARE * mooringS, APPROACH_MAX_S)

/** `elapsedS` into a mooring of `mooringS`, from the anchorage position `from`, or null when she came straight in. */
export function mooringPose(berthX: number, elapsedS: number, mooringS: number, from: Point2 | null): PassagePose {
  const inS = approachS(mooringS)
  if (elapsedS >= inS) return { x: berthX, z: 0, lines: ease((elapsedS - inS) / Math.max(1e-9, (mooringS - inS) * 0.8)), yaw: 0 }
  const u = elapsedS / inS
  const start = from ?? { x: berthX + INBOUND.x, z: INBOUND.z }
  // still coming ahead when the push starts, but abreast of the berth before she is among her neighbours
  const inbound = ease(u / 0.65)
  const push = ease((u - 0.5) / 0.5)
  // an S from the course she has to the berth's: she turns in, and is parallel to the quay again when she gets there
  const [dx, dz] = [berthX - start.x, STANDOFF_Z - start.z]
  return { x: start.x + dx * inbound, z: start.z + dz * ease(inbound) - STANDOFF_Z * push, lines: 0, yaw: -Math.atan2(dz * 6 * inbound * (1 - inbound), Math.max(1e-9, dx)) }
}

/** `elapsedS` into an unmooring of `unmooringS`. A departure held up by a boom keeps her steaming until she has gone. */
export function unmooringPose(berthX: number, elapsedS: number, unmooringS: number): PassagePose {
  const letGoS = Math.min(LET_GO_SHARE * unmooringS, LET_GO_MAX_S)
  if (elapsedS <= letGoS) return { x: berthX, z: 0, lines: 1 - ease(elapsedS / Math.max(1e-9, letGoS)), yaw: 0 }
  const u = (elapsedS - letGoS) / (unmooringS - letGoS)
  const ahead = Math.max(0, (u - 0.35) / 0.65) ** 2 // gathering way
  // she turns out to sea as she gathers way, and holds that course once `OUTBOUND` is behind her
  const off = ahead < 1 ? ahead ** 1.5 : 1 + 1.5 * (ahead - 1)
  return { x: berthX + OUTBOUND.x * ahead, z: STANDOFF_Z * ease(u / 0.5) + OUTBOUND.z * off, lines: 0, yaw: -Math.atan2(OUTBOUND.z * 1.5 * Math.sqrt(Math.min(1, ahead)), OUTBOUND.x) }
}
