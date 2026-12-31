/** What stands and is painted at the truck places beside the gate (#577): the place's number and the driver's shelter. Pure. */
/** Side of a driver's shelter, and height of a painted number (m). */
export const SHELTER_M = 1.3
export const NUMBER_M = 2

/** The shelter stands beside the cab, where neither the trucks that back in and drive off nor the shuttle carrier come (`tests/truck-path.test.ts`). */
export const shelterAt = (place: { x: number; z: number }): { x: number; z: number } => ({ x: place.x + 2.75, z: place.z + 7.5 })

export interface SignPiece {
  x: number
  z: number
  w: number
  d: number
}

/** The bars of each digit, as on a stencil: top, upper left, upper right, middle, lower left, lower right, bottom. */
const BARS = ['1110111', '0010010', '1011101', '1011011', '0111010', '1101011', '1101111', '1010010', '1111111', '1111011']

/** A number painted on the ground, read from the south: flat bars around (0, 0), `height` m tall. */
export function stencilNumber(n: number, height: number): SignPiece[] {
  const [w, bar, half] = [height * 0.5, height * 0.13, height / 2]
  const digits = String(n)
  return [...digits].flatMap((digit, i) => {
    const x = (i - (digits.length - 1) / 2) * (w + 2 * bar)
    const side = (dx: number, dz: number): SignPiece => ({ x: x + dx * (w / 2 - bar / 2), z: (dz * half) / 2, w: bar, d: half - bar * 1.2 })
    const level = (dz: number): SignPiece => ({ x, z: dz * (half - bar / 2), w: w - bar * 0.4, d: bar })
    const all = [level(-1), side(-1, -1), side(1, -1), level(0), side(-1, 1), side(1, 1), level(1)]
    return all.filter((_, k) => BARS[Number(digit)][k] === '1')
  })
}

export interface ShelterPart {
  of: 'steel' | 'pane' | 'yellow' | 'line'
  x: number
  y: number
  z: number
  w: number
  h: number
  d: number
}

/** A driver's shelter around (0, 0): a steel frame with glass on three sides, open away from the trailer, a post with the button that calls the shuttle, and the place's number over the roof. */
export function shelterParts(n: number): ShelterPart[] {
  const half = SHELTER_M / 2
  const out: ShelterPart[] = []
  const add = (of: ShelterPart['of'], x: number, y: number, z: number, w: number, h: number, d: number) => out.push({ of, x, y, z, w, h, d })
  add('yellow', 0, 0.08, 0, SHELTER_M, 0.16, SHELTER_M)
  add('steel', 0, 0.17, 0, SHELTER_M - 0.1, 0.03, SHELTER_M - 0.1)
  const edge = half - 0.05
  for (const x of [-edge, edge]) for (const z of [-edge, edge]) add('steel', x, 1.25, z, 0.07, 2.2, 0.07)
  // glass towards the trailer and to both sides, with a rail at hip height and a yellow foot plate
  for (const z of [-edge, edge]) {
    add('pane', 0, 1.35, z, SHELTER_M - 0.17, 1.85, 0.02)
    add('steel', 0, 1.05, z, SHELTER_M - 0.17, 0.05, 0.04)
    add('yellow', 0, 0.31, z, SHELTER_M - 0.17, 0.22, 0.03)
  }
  add('pane', -edge, 1.35, 0, 0.02, 1.85, SHELTER_M - 0.17)
  add('steel', -edge, 1.05, 0, 0.04, 0.05, SHELTER_M - 0.17)
  add('yellow', -edge, 0.31, 0, 0.03, 0.22, SHELTER_M - 0.17)
  add('steel', 0, 2.4, 0, SHELTER_M + 0.1, 0.1, SHELTER_M + 0.1)
  add('yellow', 0, 2.36, 0, SHELTER_M + 0.12, 0.05, SHELTER_M + 0.12)
  // the button's post
  add('steel', -0.3, 0.75, -0.25, 0.16, 1.15, 0.16)
  add('yellow', -0.27, 1.42, -0.25, 0.2, 0.26, 0.24)
  // the number, on a board that drivers read as they come from the south
  add('steel', 0, 2.8, 0, 0.8, 0.7, 0.06)
  for (const b of stencilNumber(n, 0.5)) add('line', b.x, 2.8 - b.z, 0.035, b.w, b.d, 0.02)
  return out
}
