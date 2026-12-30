/**
 * Where the sun's shadow map looks and when it is drawn again. The map covers the ground in view (not a fixed square round
 * the origin), so shadows are sharp close up and reach the whole terminal from afar.
 *
 * The box moves in coarse steps of whole texels: a small camera move keeps the same box, and shadow edges do not crawl.
 */
import * as THREE from 'three'

/** Ground that can hold shadows worth drawing (m). */
export interface GroundBounds {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

export interface ShadowBox {
  /** Half the side of the square the map covers (m). */
  half: number
  centre: THREE.Vector3
  /** Changes only when the map must be drawn from another place. */
  key: string
}

/** Half sides to choose from: about a third apart, so zooming changes the box a few times, not every frame. */
const HALF_SIDES_M = [80, 110, 150, 200, 270, 360, 480, 640, 850, 1100]
/** The centre moves in steps of this share of the half side: 1/16 of the map, a whole number of texels at 512 and up. */
const STEP = 1 / 8
/** Tallest shadow caster (m): the tip of a raised STS boom is about 126 m up (#301). */
const TALLEST_M = 130

const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]] as const

/** The points where the view meets the ground, no farther than `reach` m and inside `bounds`. */
function groundInView(camera: THREE.PerspectiveCamera, bounds: GroundBounds): THREE.Vector3[] {
  const eye = camera.position
  const reach = 220 + 6 * Math.max(0, eye.y)
  const { clamp } = THREE.MathUtils
  return CORNERS.map(([x, y]) => {
    const ray = new THREE.Vector3(x, y, 0.5).unproject(camera).sub(eye).normalize()
    const distance = ray.y < 0 ? Math.min(reach, -eye.y / ray.y) : reach
    return new THREE.Vector3(clamp(eye.x + ray.x * distance, bounds.minX, bounds.maxX), 0, clamp(eye.z + ray.z * distance, bounds.minZ, bounds.maxZ))
  })
}

/** The box for a camera (matrices up to date) and a unit vector towards the sun. */
export function shadowBoxFor(camera: THREE.PerspectiveCamera, toSun: THREE.Vector3, bounds: GroundBounds): ShadowBox {
  // the axes of the shadow camera: it looks along -toSun with +y up
  const right = new THREE.Vector3(0, 1, 0).cross(toSun).normalize()
  const up = toSun.clone().cross(right)
  const points = groundInView(camera, bounds)
  const range = (axis: THREE.Vector3): [number, number] => {
    const along = points.map((p) => p.dot(axis))
    return [Math.min(...along), Math.max(...along)]
  }
  const [r0, r1] = range(right)
  const [u0, u1] = range(up)
  const needed = Math.max(r1 - r0, u1 - u0) / 2 + 15
  const half = HALF_SIDES_M.find((h) => h * (1 - STEP / 2) >= needed) ?? HALF_SIDES_M[HALF_SIDES_M.length - 1]
  const step = half * STEP
  const r = Math.round((r0 + r1) / 2 / step)
  const u = Math.round((u0 + u1) / 2 / step)
  // the point on the ground with those two coordinates (up.y > 0: the sun is above the ground)
  const centre = right.clone().multiplyScalar(r * step).addScaledVector(up, u * step)
  centre.addScaledVector(toSun, -centre.y / toSun.y)
  return { half, centre, key: `${half}:${r}:${u}:${toSun.toArray().map((v) => v.toFixed(4)).join(':')}` }
}

/** Points the sun's shadow camera at a box, deep enough for a raised boom anywhere over it. */
export function aimSunShadow(sun: THREE.DirectionalLight, toSun: THREE.Vector3, box: ShadowBox): void {
  // along the light: how far the box's ground reaches from its centre, and how far up the ray the tallest thing stands
  const flat = Math.hypot(toSun.x, toSun.z)
  const ground = (box.half * flat) / toSun.y
  const above = ground + TALLEST_M / toSun.y + 50
  sun.target.position.copy(box.centre)
  sun.target.updateMatrixWorld()
  sun.position.copy(box.centre).addScaledVector(toSun, above)
  sun.updateMatrixWorld()
  const camera = sun.shadow.camera
  camera.left = camera.bottom = -box.half
  camera.right = camera.top = box.half
  camera.near = 1
  camera.far = above + ground + 50
  camera.updateProjectionMatrix()
  // Bias against self-shadowed corrugation, in metres whatever the size of the box: 0.3 m of depth, about 1.4 texels of normal.
  sun.shadow.bias = -0.3 / (camera.far - camera.near)
  sun.shadow.normalBias = Math.max(0.12, (1.4 * 2 * box.half) / sun.shadow.mapSize.x)
}

/** Frames between two shadow draws while things move. The skipped frame saves the whole shadow pass; one frame of lag is not seen. */
export const SHADOW_EVERY_FRAMES = 2

/**
 * Decides per drawn frame whether the shadow map is drawn again: at once when its box or the sun moved, every
 * `SHADOW_EVERY_FRAMES` while the scene or the camera moves (boxes outside the view are not drawn, so a moving camera
 * brings in new casters), and not at all once everything is still.
 */
export class ShadowSchedule {
  private box = ''
  private content = ''
  private age = Infinity

  /** `content` names what the map shows: any change makes it stale. */
  due(box: string, content: string): boolean {
    this.age++
    const moved = box !== this.box
    if (!moved && (content === this.content || this.age < SHADOW_EVERY_FRAMES)) return false
    this.box = box
    this.content = content
    this.age = 0
    return true
  }

  /** The next frame draws the map whatever has changed. */
  invalidate(): void {
    this.box = ''
  }
}

/**
 * Call right before `renderer.render` when the shadow map is not drawn every frame. three.js uploads changed buffers once per
 * `info.render.frame`, and counts that up between the main pass's upload and the shadow pass. So a shadow pass uses up the
 * upload of the NEXT frame's main pass; with no shadow pass there either, that frame draws the old instance buffers
 * (containers missing or in the wrong place). A new number here gives every frame its own upload.
 */
export function startUploadFrame(renderer: { info: { render: { frame: number } } }): void {
  renderer.info.render.frame++
}

/**
 * three.js smooths a shadow's edge with five taps turned by a different angle in every pixel, which shows as grain along the
 * edge (worst on a phone). Four fixed taps, each already averaging four texels in hardware, give a smooth edge for less work.
 * Call before the first draw.
 */
export function useSteadyShadowEdges(): void {
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment
  const tap = (x: number, y: number): string => `texture( shadowMap, vec3( shadowCoord.xy + vec2( ${x.toFixed(2)}, ${y.toFixed(2)} ) * radius, shadowCoord.z ) )`
  THREE.ShaderChunk.shadowmap_pars_fragment = chunk
    .replace('float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;', '')
    .replace(/shadow = \(\s*texture\( shadowMap, vec3\( shadowCoord\.xy \+ vogelDiskSample[\s\S]*?\) \* 0\.2;/, `shadow = 0.25 * ( ${[tap(0.35, 0.85), tap(-0.85, 0.35), tap(-0.35, -0.85), tap(0.85, -0.35)].join(' + ')} );`)
}
