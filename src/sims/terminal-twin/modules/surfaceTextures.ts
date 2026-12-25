/**
 * Two small tiling textures made in code, shared by the sky, the water and the ground (no download, one copy per page):
 * soft noise (clouds, gusts, stains) and wave normals. The pixel functions are pure and seeded, so every load is alike.
 */
import * as THREE from 'three'

export const SURFACE_TEXTURE_SIZE = 256

function seeded(seed: number): () => number {
  let s = seed
  return () => (s = (s * 16807) % 2147483647) / 2147483647
}

/** Tiling value noise in five octaves, one grey level per pixel (RGBA). */
export function noisePixels(size = SURFACE_TEXTURE_SIZE): Uint8Array {
  const sum = new Float32Array(size * size)
  const random = seeded(7)
  for (const [cells, amplitude] of [[4, 0.5], [8, 0.27], [16, 0.14], [32, 0.09], [64, 0.05]] as const) {
    const grid = Array.from({ length: cells * cells }, random)
    const at = (x: number, y: number) => grid[(y % cells) * cells + (x % cells)]
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * cells
        const fy = (y / size) * cells
        const ix = Math.floor(fx)
        const iy = Math.floor(fy)
        const u = THREE.MathUtils.smoothstep(fx - ix, 0, 1)
        const v = THREE.MathUtils.smoothstep(fy - iy, 0, 1)
        const top = THREE.MathUtils.lerp(at(ix, iy), at(ix + 1, iy), u)
        const bottom = THREE.MathUtils.lerp(at(ix, iy + 1), at(ix + 1, iy + 1), u)
        sum[y * size + x] += amplitude * THREE.MathUtils.lerp(top, bottom, v)
      }
    }
  }
  const out = new Uint8Array(size * size * 4)
  for (let i = 0; i < sum.length; i++) out.fill(Math.min(255, sum[i] * 243), i * 4, i * 4 + 3).fill(255, i * 4 + 3, i * 4 + 4)
  return out
}

/** Tiling wave slopes: 24 waves with a whole number of periods per tile. Red and green hold the slope along x and y, 128 = flat. */
export function wavePixels(size = SURFACE_TEXTURE_SIZE): Uint8Array {
  const random = seeded(11)
  const waves = Array.from({ length: 24 }, () => {
    const cycles = 2 + random() * 16
    const heading = (random() - 0.5) * 2.4
    return { kx: Math.round(cycles * Math.cos(heading)), ky: Math.round(cycles * Math.sin(heading)), phase: random() * 2 * Math.PI, height: 0.9 / cycles }
  })
  const out = new Uint8Array(size * size * 4)
  const level = (slope: number) => THREE.MathUtils.clamp(Math.round(128 + slope * 18), 0, 255)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sx = 0
      let sy = 0
      for (const w of waves) {
        const c = Math.cos((2 * Math.PI * (w.kx * x + w.ky * y)) / size + w.phase) * w.height
        sx += c * w.kx
        sy += c * w.ky
      }
      out.set([level(sx), level(sy), 255, 255], (y * size + x) * 4)
    }
  }
  return out
}

function tiling(pixels: Uint8Array): THREE.DataTexture {
  const texture = new THREE.DataTexture(pixels, SURFACE_TEXTURE_SIZE, SURFACE_TEXTURE_SIZE)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = 4
  texture.needsUpdate = true
  return texture
}

let shared: { noise: THREE.DataTexture; waves: THREE.DataTexture } | null = null

/** The shared textures, made on first use. Never disposed: every scene of the page uses them. */
export function surfaceTextures(): { noise: THREE.DataTexture; waves: THREE.DataTexture } {
  shared ??= { noise: tiling(noisePixels()), waves: tiling(wavePixels()) }
  return shared
}
