/**
 * The telescopic spreader of the ASC and SHC rigs. At LOD0 the GLB has a fixed centre housing (`spreader_geo`) and two
 * sliding ends, `spreader_tele_fore` and `spreader_tele_aft` (end beam, tubes and, as children, the twist-locks), at rest
 * at 40 ft: the ends slide in for a 20 and the tubes disappear into the housing, nothing changes shape. The far LODs have
 * the whole spreader in one mesh, squeezed along its length, which saves two draw calls where it cannot be told apart.
 */
import type * as THREE from 'three'
import { CASTING_SPACING_M, spreaderLengthRatio } from './spreaderMode'

/** A twist-lock is a few centimetres of steel under the end beam: its shadow is never seen, and each would cost a draw call. */
export const castsSpreaderShadow = (meshName: string): boolean => !meshName.startsWith('twistlock_')

export class SpreaderTelescope {
  private readonly ends: { o: THREE.Object3D; rest: number }[] = []
  private readonly whole: { o: THREE.Object3D; pos: number; scale: number }[] = []

  /** `axis`: the spreader's long axis in the rig (ASC `z`, along the rails; SHC `x`, along the carrier). */
  constructor(private readonly axis: 'x' | 'z') {}

  /** Offers a rig node as loaded (unposed), by glTF node name; nodes of other parts are ignored. */
  add(o: THREE.Object3D, name: string, lod: string): void {
    if (name.startsWith('spreader_tele_') && !name.endsWith('_geo')) this.ends.push({ o, rest: o.position[this.axis] })
    else if (name === 'spreader_geo' && lod !== 'LOD0') this.whole.push({ o, pos: o.position[this.axis], scale: o.scale[this.axis] })
  }

  /** Sets the distance between the two end pairs of twist-locks (m). */
  setLength(lengthM: number): void {
    const inM = (CASTING_SPACING_M.long - lengthM) / 2
    for (const e of this.ends) e.o.position[this.axis] = e.rest - Math.sign(e.rest) * inM
    // the mesh node carries the meshopt dequantisation offset and scale, so scale both about the spreader centre
    const ratio = spreaderLengthRatio(lengthM)
    for (const w of this.whole) {
      w.o.scale[this.axis] = w.scale * ratio
      w.o.position[this.axis] = w.pos * ratio
    }
  }
}
