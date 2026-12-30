/** The quay laydown of removed hatch covers as a plan sees it (#419), pure: which laydown bay each panel goes to. */
import type { CranePlanLaydown } from '../decisions/types'

/** Panels lying in each laydown bay (key: index k, at `firstXM + pitchM * k`), all of one hatch. */
export type LaydownSites = Map<number, { hatch: string; count: number }>

export const laydownX = (laydown: CranePlanLaydown, site: number): number => laydown.firstXM + site * laydown.pitchM

/** Laydown bays tried on each side before a panel goes past a bridge or funnel. */
const MAX_OFF = 40

/**
 * The laydown bay a panel of `p` (its hatch, and the gantry X of its bay) goes to: the nearest with room that holds only
 * panels of its hatch. `obstacles` (#568) are the bridges and funnels the crane cannot pass boom down: a laydown bay on
 * the hatch's own side of them comes first, and one beside them is never used.
 */
export function claimSite(sites: LaydownSites, p: { hatch: string; x: number }, laydown: CranePlanLaydown, obstacles: readonly [number, number][] = []): number {
  const home = Math.max(0, Math.round((p.x - laydown.firstXM) / laydown.pitchM))
  const free = (i: number) => {
    const site = sites.get(i)
    return i >= 0 && (!site || (site.hatch === p.hatch && site.count < laydown.stackLimit))
  }
  const off = (i: number) => Math.abs(laydownX(laydown, i) - p.x)
  const clear = (i: number, from: number) => obstacles.every(([a, b]) => Math.min(laydownX(laydown, i), from) > b || Math.max(laydownX(laydown, i), from) < a)
  let past: number | null = null // the nearest one on the far side, for a hatch whose own side is full
  for (let d = 0; ; d++) {
    const cands = d === 0 ? [home] : [home - d, home + d]
    cands.sort((a, b) => off(a) - off(b) || a - b)
    for (const i of cands) {
      if (!free(i) || !clear(i, laydownX(laydown, i))) continue
      if (clear(i, p.x)) return i
      past ??= i
    }
    if (past !== null && d >= MAX_OFF) return past
  }
}
