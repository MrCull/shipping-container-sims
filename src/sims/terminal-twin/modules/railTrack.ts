/** Geometry of a railway track (#564): the rails' real section and the bed of stone. Track along x. */
import * as THREE from 'three'

/** Half the width of the bed of stone (m). */
export const TRACK_BED_HALF_M = 1.85

/** Half a 54 kg/m rail in section, `[z, y]` as parts of its height, from the foot up; the last two points are the running surface. */
const SECTION: [number, number][] = [[0.44, 0], [0.44, 0.07], [0.11, 0.18], [0.055, 0.26], [0.055, 0.68], [0.22, 0.76], [0.225, 0.93], [0.17, 1], [0, 1.004]]
const RUNNING = SECTION.length - 2

/** The two rails of every track (middles `tracksZ`) from `x0` to `x1`, foot at `y0` and top at `y1`: their rusty steel, and the bright strip the wheels run on. `gaugeM` is between the inner faces. */
export function railGeometry(x0: number, x1: number, tracksZ: readonly number[], gaugeM: number, y0: number, y1: number): { steel: THREE.BufferGeometry; running: THREE.BufferGeometry } {
  const h = y1 - y0
  const outline = [...SECTION.map(([a, b]) => [a * h, y0 + b * h]), ...SECTION.slice(0, -1).reverse().map(([a, b]) => [-a * h, y0 + b * h])]
  const middle = gaugeM / 2 + 0.225 * h
  const strip = (from: number, to: number) => {
    const p: number[] = []
    for (const rail of tracksZ.flatMap((z) => [z - middle, z + middle])) {
      for (let i = from; i < to; i++) {
        const [[za, ya], [zb, yb]] = [outline[i], outline[i + 1]]
        const [a, b] = [rail + za, rail + zb]
        p.push(x0, ya, a, x1, ya, a, x1, yb, b, x0, ya, a, x1, yb, b, x0, yb, b)
      }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3))
    g.computeVertexNormals()
    return g
  }
  const steel = [strip(0, RUNNING), strip(RUNNING + 2, outline.length - 1)]
  const joined = new THREE.BufferGeometry()
  for (const name of ['position', 'normal']) joined.setAttribute(name, new THREE.Float32BufferAttribute(steel.flatMap((g) => [...g.getAttribute(name).array]), 3))
  for (const g of steel) g.dispose()
  return { steel: joined, running: strip(RUNNING, RUNNING + 2) }
}

/** A little above the slab it lies on (m), lower at its edges. */
const [CROWN_M, EDGE_M] = [0.052, 0.042]

/** The bed of stone from `x0` to `x1`, its picture repeating every `repeatM`; darker and browner between the rails, and never the same twice. */
export function stoneBed(x0: number, x1: number, z: number, repeatM: number): THREE.BufferGeometry {
  const rows = [-1, -0.62, -0.47, -0.3, 0, 0.3, 0.47, 0.62, 1]
  const columns = Math.ceil((x1 - x0) / 8)
  const [position, uv, colour, index]: number[][] = [[], [], [], []]
  for (let i = 0; i <= columns; i++) {
    const x = x0 + ((x1 - x0) * i) / columns
    const patch = 0.5 + 0.5 * Math.sin(i * 1.7) * Math.sin(i * 0.61 + 2)
    rows.forEach((r, j) => {
      position.push(x, Math.abs(r) > 0.8 ? EDGE_M : CROWN_M, z + r * TRACK_BED_HALF_M)
      uv.push((x - x0) / repeatM, (r + 1) / 2)
      // brake dust and rust by the rails, oil in the middle
      const near = Math.abs(Math.abs(r) - 0.47) < 0.05 ? 1 : 0
      const oil = Math.abs(r) < 0.1 ? 0.35 * patch : 0
      const tone = (0.86 + 0.14 * patch) * (1 - oil)
      colour.push(tone * (1 - 0.1 * near), tone * (1 - 0.22 * near), tone * (1 - 0.36 * near))
      if (i > 0 && j > 0) {
        const [a, b] = [(i - 1) * rows.length + j, i * rows.length + j]
        index.push(a - 1, a, b, a - 1, b, b - 1)
      }
    })
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}
