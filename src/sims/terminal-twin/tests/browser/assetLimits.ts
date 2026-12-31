/** The triangle limits of `assets/budgets.json` for the asset viewer specs, so a spec never holds its own copy. */
import budgets from '../../assets/budgets.json' with { type: 'json' }
import { expect } from './twinTest'

type Lods = Record<string, { maxTriangles: number }>

const kinds = budgets.kinds as unknown as Record<string, { lods: Lods }>

/** Every level the budget names for `kind` is in `lods` and within its limit. */
export function expectWithinTriangleLimits(kind: string, lods: Record<string, { triangles: number }>): void {
  for (const [lod, { maxTriangles }] of Object.entries(kinds[kind].lods))
    expect(lods[lod]?.triangles, `${kind} ${lod} triangles (assets/budgets.json)`).toBeLessThanOrEqual(maxTriangles)
}
