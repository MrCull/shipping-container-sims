/**
 * Lorries parked up as scenery: a tractor with a curtain-side trailer, 16.5 m long. The trailer is built in code, [A] after
 * a 13.6 m three-axle Schmitz Cargobull S.CS: 2.55 m wide, 4 m high, axles 1.31 m apart. The tractors near the camera are the
 * models the simulation's own trucks use (`truckAssets.ts`: Volvo FH, Scania R, DAF XF); a plain cab stands in for them
 * until they have loaded, and far off. The simulation does not know these lorries.
 */
import * as THREE from 'three'
import { lcg } from './backdropGeometry'
import { AMBER, BLACK, createPaintedMaterial, FRAME, GLASS, HEADLIGHT, METAL, own, PartPainter, RIM, RUBBER, SLOT, TAIL_LIGHT, TRUCK_WHEEL_R, type Finish, type Point } from './paintedParts'
import { ParkedVehicles, type ParkedSpot } from './parkedVehicles'
import { instancedTruckMaterial, liveryColours, liveryShift, truckPart, truckVariantOf, TRUCK_SHAPES, type TruckModels, type TruckShape } from './truckAssets'

export interface ParkedTruck extends ParkedSpot {
  shape: TruckShape
  /** Livery tile of the tractor; `cab` is its colour. */
  livery: number
  cab: string
  trailer: string
  stripe: string
}

const TRAILERS = ['#e4e4df', '#d3d7d9', '#8e3d30', '#2d5b8c', '#c9c2ae'] as const
const STRIPES = ['#2f5f92', '#a03329', '#3c6e52', '#c98a2b', '#4a5058'] as const
/** Trailers dark enough to carry a white stripe. */
const DARK: readonly string[] = ['#8e3d30', '#2d5b8c']

/** A lorry in its bay, a little off the middle and not quite straight. Which one it is follows from where it stands. */
export function parkedTruckAt(random: () => number, x: number, z: number): ParkedTruck {
  const { shape, livery } = truckVariantOf(Math.floor(random() * 997))
  const trailer = TRAILERS[Math.floor(random() * TRAILERS.length)]
  const jitter = lcg(Math.round(x * 7 + z * 131))
  jitter()
  return {
    x: x + (jitter() - 0.5) * 0.4,
    z: z + (jitter() - 0.5) * 0.9,
    yaw: (jitter() - 0.5) * 0.03,
    shape,
    livery,
    cab: liveryColours(livery).cab,
    trailer,
    stripe: DARK.includes(trailer) ? '#e4e4df' : STRIPES[Math.floor(jitter() * STRIPES.length)],
  }
}

const CAB: Finish = { slot: SLOT.cab, colour: '#ffffff', roughness: 0.4 }
const TRAILER: Finish = { slot: SLOT.trailer, colour: '#ffffff', roughness: 0.65 }
const CURTAIN: Finish = { ...TRAILER, curtain: 1 }
const STRIPE: Finish = { slot: SLOT.stripe, colour: '#ffffff', roughness: 0.6 }

/** The truck's front is at -z. Heights and lengths in metres. */
const CAB_FRONT = -8.25
const CAB_BACK = -5.95
const TRAILER_FRONT = -5.35
const TRAILER_BACK = 8.25
const TRAILER_HALF = 1.27
const FLOOR_Y = 1.2
const ROOF_Y = 4
const WHEEL_R = TRUCK_WHEEL_R
const TRACTOR_AXLES = [-6.9, -3.2] as const
const TRAILER_AXLES = [3.1, 4.41, 5.72] as const

/** Levels of the cab from its floor to the roof fairing: height, half width, front and back. */
const CAB_LEVELS = [
  { y: 0.95, half: 1.22, front: CAB_FRONT, back: CAB_BACK },
  { y: 1.9, half: 1.24, front: CAB_FRONT, back: CAB_BACK },
  { y: 2.85, half: 1.2, front: CAB_FRONT + 0.22, back: CAB_BACK },
  { y: 3.15, half: 1.18, front: CAB_FRONT + 0.4, back: CAB_BACK },
  { y: 3.8, half: 1.08, front: CAB_FRONT + 1.35, back: CAB_BACK },
] as const
/** Which gap between two levels is the windscreen. */
const WINDSCREEN = 1

/** The cab's shell. `corner` cuts its two front corners (m), 0 leaves them square. */
function addCab(p: PartPainter, corner: number): void {
  const rings = CAB_LEVELS.map(({ y, half, front, back }): Point[] =>
    corner > 0
      ? [[-half, y, back], [half, y, back], [half, y, front + corner], [half - corner, y, front], [corner - half, y, front], [-half, y, front + corner]]
      : [[-half, y, back], [half, y, back], [half, y, front], [-half, y, front]])
  const windscreenFace = corner > 0 ? 3 : 2
  for (let level = 0; level + 1 < rings.length; level++) {
    const [low, high] = [rings[level], rings[level + 1]]
    low.forEach((a, i) => {
      const j = (i + 1) % low.length
      p.face([a, low[j], high[j], high[i]], level === WINDSCREEN && i === windscreenFace ? GLASS : CAB)
    })
  }
  p.face(rings[rings.length - 1], CAB)
}

/** The stand-in tractor. */
function addTractor(p: PartPainter): void {
  addCab(p, 0.2)
  // cab: side windows, door edges, grille, bumper, lamps, visor, mirrors, steps
  p.sides([[1.245, 1.95, -6.75], [1.245, 1.95, -7.85], [1.215, 2.72, -7.68], [1.215, 2.72, -6.75]], GLASS)
  p.sidePanel(1.245, 1, 1.9, -6.69, -6.66, BLACK)
  p.sides([[1.235, 0.95, -6.28], [1.235, 0.95, -7.52], [1.235, 1.12, -7.3], [1.235, 1.12, -6.5]], BLACK)
  p.endPanel(-1, CAB_FRONT - 0.01, -0.86, 0.86, 1.05, 1.68, BLACK)
  for (const y of [1.2, 1.36, 1.52]) p.endPanel(-1, CAB_FRONT - 0.02, -0.8, 0.8, y, y + 0.05, METAL)
  p.box(-1.24, 1.24, 0.36, 0.95, CAB_FRONT - 0.06, -7.52, CAB)
  p.endPanel(-1, CAB_FRONT - 0.07, -0.62, 0.62, 0.42, 0.72, BLACK)
  p.endPanel(-1, CAB_FRONT - 0.08, -0.26, 0.26, 0.5, 0.61, own('#dfe0d8'))
  for (const s of [-1, 1]) {
    p.endPanel(-1, CAB_FRONT - 0.07, s * 0.95 - 0.21, s * 0.95 + 0.21, 0.66, 0.86, HEADLIGHT)
    p.endPanel(-1, CAB_FRONT + 0.36, s * 0.75 - 0.09, s * 0.75 + 0.09, 3.0, 3.07, AMBER)
  }
  p.box(-1.02, 1.02, 2.78, 2.92, CAB_FRONT - 0.02, CAB_FRONT + 0.3, BLACK)
  p.boxes(1.2, 1.46, 2.05, 2.75, -7.96, -7.84, BLACK)
  p.boxes(0.95, 1.22, 0.4, 0.95, -6.28, CAB_BACK, BLACK)
  // tractor frame, fuel tanks, mudguards over the drive axle, fifth wheel
  p.box(-0.45, 0.45, 0.7, 1, -7.5, -2.3, FRAME)
  p.boxes(0.62, 1.2, 0.42, 0.98, -5.85, -4.25, METAL)
  p.boxes(0.66, 1.24, 1.03, 1.08, -3.78, -2.62, BLACK)
  p.wheels(TRACTOR_AXLES[0], 1.22, 0.32)
  p.wheels(TRACTOR_AXLES[1], 1.24, 0.6)
}

/** The curtain-side trailer. */
function addTrailer(p: PartPainter): void {
  const H = TRAILER_HALF
  const [front, back] = [TRAILER_FRONT, TRAILER_BACK]
  // body: front wall with its frame, curtains between a dark floor rail and a roof rail, stripe
  p.box(-H, H, FLOOR_Y + 0.16, ROOF_Y, front, back, TRAILER)
  p.endPanel(-1, front - 0.01, -H + 0.12, H - 0.12, FLOOR_Y + 0.3, ROOF_Y - 0.14, own('#c3c7c8', 0.5))
  p.sidePanel(H + 0.01, FLOOR_Y + 0.2, ROOF_Y - 0.16, front + 0.3, back - 0.22, CURTAIN)
  p.boxes(H - 0.02, H + 0.035, ROOF_Y - 0.13, ROOF_Y - 0.02, front, back, METAL)
  p.sidePanel(H + 0.025, FLOOR_Y + 0.17, ROOF_Y - 0.13, front, front + 0.26, METAL)
  p.sidePanel(H + 0.025, FLOOR_Y + 0.17, ROOF_Y - 0.13, back - 0.18, back, METAL)
  p.sides([[H + 0.025, 1.75, 5.6], [H + 0.025, 1.75, -3.6], [H + 0.025, 2.3, -3.2], [H + 0.025, 2.3, 6]], STRIPE)
  p.sides([[H + 0.025, 2.42, 6.1], [H + 0.025, 2.42, 3.2], [H + 0.025, 2.6, 3.34], [H + 0.025, 2.6, 6.24]], STRIPE)
  p.box(-H - 0.01, H + 0.01, FLOOR_Y - 0.06, FLOOR_Y + 0.17, front, back + 0.01, FRAME)
  // the straps and buckles that hold the curtain down, and the reflecting tape along the floor
  for (let z = front + 0.62; z < back - 0.4; z += 0.68) {
    p.sidePanel(H + 0.03, FLOOR_Y + 0.02, FLOOR_Y + 0.42, z - 0.025, z + 0.025, BLACK)
    p.sidePanel(H + 0.036, FLOOR_Y + 0.12, FLOOR_Y + 0.22, z - 0.04, z + 0.04, METAL)
  }
  for (let z = front + 0.3; z < back - 0.8; z += 1.36) p.sidePanel(H + 0.022, FLOOR_Y - 0.04, FLOOR_Y + 0.01, z, z + 0.5, own('#e9e4d2', 0.3))
  for (const z of [-4.2, -1.2, 1.8, 7.4]) p.sidePanel(H + 0.03, FLOOR_Y + 0.03, FLOOR_Y + 0.09, z, z + 0.12, AMBER)
  // the roof is a shade off the sides, with the bows under its sheet
  const roof = own('#c9ccca')
  p.face([[-H + 0.08, ROOF_Y + 0.01, back - 0.08], [H - 0.08, ROOF_Y + 0.01, back - 0.08], [H - 0.08, ROOF_Y + 0.01, front + 0.08], [-H + 0.08, ROOF_Y + 0.01, front + 0.08]], roof)
  for (let z = front + 1; z < back - 0.5; z += 1.36) p.face([[-H + 0.1, ROOF_Y + 0.02, z + 0.05], [H - 0.1, ROOF_Y + 0.02, z + 0.05], [H - 0.1, ROOF_Y + 0.02, z], [-H + 0.1, ROOF_Y + 0.02, z]], own('#b6bab9'))
  // rear: a steel frame round two doors, each with two lock rods in keepers, handles and hinges
  const rear = back + 0.015
  p.endPanel(1, rear, -H, H, ROOF_Y - 0.16, ROOF_Y - 0.02, METAL)
  for (const s of [-1, 1]) p.endPanel(1, rear, s * (H - 0.045) - 0.045, s * (H - 0.045) + 0.045, FLOOR_Y + 0.17, ROOF_Y - 0.16, METAL)
  p.endPanel(1, rear, -0.012, 0.012, FLOOR_Y + 0.2, ROOF_Y - 0.16, BLACK)
  for (const x of [-0.86, -0.34, 0.34, 0.86]) {
    p.box(x - 0.022, x + 0.022, FLOOR_Y + 0.18, ROOF_Y - 0.18, back, back + 0.05, METAL)
    for (const y of [1.5, 2.7, 3.6]) p.box(x - 0.06, x + 0.06, y, y + 0.09, back, back + 0.035, METAL)
    p.box(x - 0.02, x + 0.24 * -Math.sign(x), 2.0, 2.05, back + 0.05, back + 0.075, METAL)
  }
  for (const s of [-1, 1]) for (const y of [1.6, 2.4, 3.2, 3.7]) p.endPanel(1, rear + 0.01, s * 1.14 - 0.1, s * 1.14 + 0.1, y, y + 0.07, METAL)
  // lamps in their panel, plate, buffers and the red and white bar that keeps cars out
  p.endPanel(1, rear, -H, H, FLOOR_Y - 0.06, FLOOR_Y + 0.17, FRAME)
  for (const s of [-1, 1]) {
    p.endPanel(1, rear + 0.01, s * 1.0 - 0.22, s * 1.0 + 0.06 * s + 0.1, FLOOR_Y - 0.02, FLOOR_Y + 0.12, TAIL_LIGHT)
    p.endPanel(1, rear + 0.012, s * 0.7 - 0.06, s * 0.7 + 0.06, FLOOR_Y - 0.02, FLOOR_Y + 0.12, AMBER)
    p.box(s * 1.1 - 0.08, s * 1.1 + 0.08, FLOOR_Y - 0.3, FLOOR_Y - 0.08, back - 0.05, back + 0.07, BLACK)
    p.box(s * 0.7 - 0.04, s * 0.7 + 0.04, 0.6, FLOOR_Y - 0.06, back - 0.4, back - 0.3, FRAME)
  }
  p.endPanel(1, rear + 0.01, -0.26, 0.26, FLOOR_Y, FLOOR_Y + 0.11, own('#dfe0d8'))
  p.box(-1.2, 1.2, 0.5, 0.64, back - 0.35, back - 0.22, FRAME)
  for (const [x, c] of [[-0.98, '#b3201a'], [-0.56, '#e6e4dc'], [0.56, '#e6e4dc'], [0.98, '#b3201a']] as const) p.endPanel(1, back - 0.21, x - 0.2, x + 0.2, 0.52, 0.62, own(c, 0.5))
  // underneath: two rails with cross members, side guards on posts, pallet box, spare wheel, landing legs with their feet
  p.boxes(0.45, 0.57, 0.86, FLOOR_Y - 0.06, front + 1.9, back - 0.3, FRAME)
  p.box(-0.6, 0.6, 0.98, FLOOR_Y - 0.06, front + 0.2, front + 2, FRAME)
  for (const z of [-0.6, 0.9, 2.2, 7.2]) p.box(-1.1, 1.1, 1.02, FLOOR_Y - 0.06, z, z + 0.1, FRAME)
  for (const y of [0.5, 0.82]) p.boxes(1.17, 1.21, y, y + 0.13, -0.5, 2.3, METAL)
  for (const z of [-0.4, 0.9, 2.1]) p.boxes(1.12, 1.17, 0.5, FLOOR_Y - 0.06, z, z + 0.06, FRAME)
  p.box(0.62, 1.1, 0.52, 1.0, 0.1, 1.9, BLACK)
  p.box(-1.05, -0.62, 0.56, 1.0, 0.3, 1.5, METAL)
  p.boxes(0.74, 0.88, 0.16, FLOOR_Y - 0.06, -1.76, -1.62, FRAME)
  p.boxes(0.66, 0.96, 0.1, 0.17, -1.82, -1.56, FRAME)
  p.box(-0.74, 0.74, 0.62, 0.68, -1.72, -1.66, METAL)
  // axles, a plastic guard over each wheel, flaps
  for (const z of TRAILER_AXLES) {
    p.box(-0.85, 0.85, WHEEL_R - 0.07, WHEEL_R + 0.07, z - 0.07, z + 0.07, FRAME)
    p.boxes(0.3, 0.62, 0.6, 0.86, z - 0.12, z + 0.3, BLACK)
    p.boxes(0.82, 1.25, 1.03, 1.07, z - 0.46, z + 0.46, BLACK)
    p.wheels(z, 1.24, 0.38, true)
  }
  p.boxes(0.84, 1.24, 0.24, 1.0, TRAILER_AXLES[2] + 0.6, TRAILER_AXLES[2] + 0.62, BLACK)
}

/** The truck seen from nearby, with the stand-in tractor. */
export function nearTruckGeometry(): THREE.BufferGeometry {
  const p = new PartPainter()
  addTractor(p)
  addTrailer(p)
  return p.build()
}

/** Only its trailer: what stays of it once the tractors' models are there. */
export function nearTrailerGeometry(): THREE.BufferGeometry {
  const p = new PartPainter()
  addTrailer(p)
  return p.build()
}

/** The truck from far off: the same outline and colours with a tenth of the faces. */
export function farTruckGeometry(): THREE.BufferGeometry {
  const p = new PartPainter()
  addCab(p, 0)
  p.sidePanel(1.25, 1.95, 2.7, -7.75, -6.75, GLASS)
  p.endPanel(-1, CAB_FRONT - 0.02, -0.86, 0.86, 1.05, 1.68, BLACK)
  p.box(-1.2, 1.2, 0.36, 0.95, CAB_FRONT, -7.5, CAB)
  p.box(-TRAILER_HALF, TRAILER_HALF, FLOOR_Y, ROOF_Y, TRAILER_FRONT, TRAILER_BACK, TRAILER, own('#c9ccca'))
  p.sidePanel(TRAILER_HALF + 0.03, 1.75, 2.3, -3.4, 5.8, STRIPE)
  p.sidePanel(0.5, 0.75, FLOOR_Y, -5.9, 7.9, FRAME)
  for (const z of TRACTOR_AXLES) p.sidePanel(1.23, 0.05, 0.95, z - 0.42, z + 0.42, RUBBER)
  p.sidePanel(1.23, 0.05, 0.95, TRAILER_AXLES[0] - 0.42, TRAILER_AXLES[2] + 0.42, RUBBER)
  for (const z of [...TRACTOR_AXLES, ...TRAILER_AXLES]) p.sidePanel(1.25, WHEEL_R - 0.23, WHEEL_R + 0.23, z - 0.23, z + 0.23, RIM)
  return p.build()
}

/** Within this the tractors have the models' near level, beyond it their middle one (m). */
const TRACTOR_CLOSE_M = 45
/** The models' front axle stands 8.4 m ahead of their origin, facing +x; here it is at `TRACTOR_AXLES[0]`, facing -z. */
const MODEL_FRONT_AXLE_M = 8.4

/** Gives the parked trucks the models' tractors. */
function useTractorModels(park: ParkedVehicles, trucks: readonly ParkedTruck[], models: TruckModels): void {
  const material = instancedTruckMaterial(models)
  const paint = { liveryTile: (i: number) => liveryShift(trucks[i].livery) }
  const closeUps = TRUCK_SHAPES.flatMap((shape) =>
    ([[0, 0, TRACTOR_CLOSE_M], [1, TRACTOR_CLOSE_M, Infinity]] as const).map(([level, fromM, toM]) => ({
      geometry: truckPart(models, shape, level, 'tractor').rotateY(Math.PI / 2).translate(0, 0, MODEL_FRONT_AXLE_M + TRACTOR_AXLES[0]),
      material,
      has: (i: number) => trucks[i].shape === shape,
      fromM,
      toM,
      replaces: false,
      paint,
    })),
  )
  park.addCloseUp(closeUps, nearTrailerGeometry())
}

/** The trucks standing on ground `y` high; everything made goes through `track` for disposal. */
export function buildParkedTrucks(trucks: readonly ParkedTruck[], y: number, track: <T extends { dispose(): void }>(thing: T) => T): ParkedVehicles {
  const park = new ParkedVehicles(trucks, {
    name: 'parkedTrucks',
    near: nearTruckGeometry(),
    far: farTruckGeometry(),
    material: createPaintedMaterial(),
    y,
    paint: { cabPaint: (i) => trucks[i].cab, trailerPaint: (i) => trucks[i].trailer, stripePaint: (i) => trucks[i].stripe },
  }, track)
  park.useTruckModels = (models) => useTractorModels(park, trucks, models)
  return park
}
