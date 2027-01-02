/** Other ways to split a ship between its cranes (#663), from the plan request and the plan that was accepted. Pure. */
import { balancedMovesSplit, type CranePlanReply, type CranePlanRequest } from '../engine'

export type CraneAlternative = {
  /** Stable name: what was changed. */
  id: string
  change: { kind: 'shift'; bay: number; fromStsId: string; toStsId: string } | { kind: 'fewer-cranes'; cranes: number }
  /** `null` = there is no such split, and `why`. */
} & ({ reply: CranePlanReply } | { reply: null; why: string })

const railIndexOf = (req: CranePlanRequest): Map<string, number> => new Map(req.cranes.map((c) => [c.stsId, c.railIndex]))

/** One line per plan: who works which bays and packages, in rail order. Two plans with the same key are the same plan. */
export function planKey(req: CranePlanRequest, reply: CranePlanReply): string {
  const rail = railIndexOf(req)
  return [...reply.cranes]
    .sort((a, b) => (rail.get(a.stsId) as number) - (rail.get(b.stsId) as number))
    .map((c) => `${c.stsId}:${c.bays.join(',')}:${c.packageIds.join(',')}`)
    .join('|')
}

/** Lists merged into one: each keeps its own order, and the request's order says which comes next. */
function merged(lists: string[][], place: ReadonlyMap<string, number>): string[] {
  const queues = lists.map((l) => [...l]).filter((l) => l.length > 0)
  const out: string[] = []
  while (queues.length > 0) {
    let best = 0
    for (let i = 1; i < queues.length; i++) if ((place.get(queues[i][0]) as number) < (place.get(queues[best][0]) as number)) best = i
    out.push(queues[best].shift() as string)
    if (queues[best].length === 0) queues.splice(best, 1)
  }
  return out
}

/** The accepted plan with its bays shared out anew: every crane's packages stay in the order the accepted plan had them. */
function withBays(req: CranePlanRequest, accepted: CranePlanReply, split: { stsId: string; bays: number[] }[]): CranePlanReply {
  const place = new Map(req.order.map((id, i) => [id, i]))
  const bayOf = new Map(req.bays.flatMap((b) => b.packages.map((p) => [p.id, b.bay] as const)))
  return {
    cranes: split.map(({ stsId, bays }) => {
      const own = new Set(bays)
      return { stsId, bays, packageIds: merged(accepted.cranes.map((c) => c.packageIds.filter((id) => own.has(bayOf.get(id) as number))), place) }
    }),
  }
}

/** Every alternative of the first round, those that break a rule too: one bay over each boundary both ways, and one crane fewer. */
export function craneAlternatives(req: CranePlanRequest, accepted: CranePlanReply): CraneAlternative[] {
  const rail = railIndexOf(req)
  const line = [...accepted.cranes].sort((a, b) => (rail.get(a.stsId) as number) - (rail.get(b.stsId) as number))
  const out: CraneAlternative[] = []
  for (let i = 0; i + 1 < line.length; i++) {
    for (const [from, to] of [[i, i + 1], [i + 1, i]] as const) {
      const bay = to > from ? line[from].bays[line[from].bays.length - 1] : line[from].bays[0]
      const split = line.map((c, k) => ({ stsId: c.stsId, bays: k === from ? c.bays.filter((b) => b !== bay) : k === to ? [...c.bays, bay].sort((a, b) => a - b) : [...c.bays] }))
      const [fromStsId, toStsId] = [line[from].stsId, line[to].stsId]
      out.push({ id: `bay ${bay}: ${fromStsId} to ${toStsId}`, change: { kind: 'shift', bay, fromStsId, toStsId }, reply: withBays(req, accepted, split) })
    }
  }
  if (line.length > 1) {
    const cranes = line.length - 1
    const split = balancedMovesSplit({ ...req, maxSts: cranes })
    const fewer = { id: `${cranes} cranes`, change: { kind: 'fewer-cranes', cranes } as const }
    out.push(split.length === cranes ? { ...fewer, reply: withBays(req, accepted, split) } : { ...fewer, reply: null, why: `no ${cranes} cranes side by side can reach all bays` })
  }
  return out
}

/** Bays and packages that another crane works than in the accepted plan. */
export function ownerChanges(accepted: CranePlanReply['cranes'], other: CranePlanReply['cranes']): { bays: number; packages: number } {
  const owners = (pick: 'bays' | 'packageIds') => new Map(accepted.flatMap((c) => (c[pick] as (string | number)[]).map((x) => [x, c.stsId] as const)))
  const count = (pick: 'bays' | 'packageIds') => {
    const was = owners(pick)
    return other.reduce((n, c) => n + (c[pick] as (string | number)[]).filter((x) => was.get(x) !== c.stsId).length, 0)
  }
  return { bays: count('bays'), packages: count('packageIds') }
}
