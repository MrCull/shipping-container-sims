/** The quay laydown of removed hatch covers as a plan sees it (#419), pure: which laydown bay each panel goes to. */
import type { CranePlanLaydown } from '../decisions/types'

/** Panels lying in each laydown bay (key: index k, at `firstXM + pitchM * k`), all of one hatch. */
export type LaydownSites = Map<number, { hatch: string; count: number }>

export const laydownX = (laydown: CranePlanLaydown, site: number): number => laydown.firstXM + site * laydown.pitchM

/** The laydown bay a panel of `p` (its hatch, and the gantry X of its bay) goes to: the nearest with room that holds only panels of its hatch. */
export function claimSite(sites: LaydownSites, p: { hatch: string; x: number }, laydown: CranePlanLaydown): number {
  const home = Math.max(0, Math.round((p.x - laydown.firstXM) / laydown.pitchM))
  const free = (i: number) => {
    const site = sites.get(i)
    return i >= 0 && (!site || (site.hatch === p.hatch && site.count < laydown.stackLimit))
  }
  const off = (i: number) => Math.abs(laydownX(laydown, i) - p.x)
  for (let d = 0; ; d++) {
    const cands = d === 0 ? [home] : [home - d, home + d]
    cands.sort((a, b) => off(a) - off(b) || a - b)
    for (const i of cands) if (free(i)) return i
  }
}
