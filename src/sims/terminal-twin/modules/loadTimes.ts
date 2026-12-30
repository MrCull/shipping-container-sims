/**
 * When the quay cranes are expected to load each box of the ships at the quay, for the yard pages (`yardBlocks.ts`): a box
 * that leaves its stack before the wanted one is not in its way. Pure, and built only from what had happened at `nowS`.
 */
import type { SimQuery } from '../engine'

/** `boxId` to the time (s) it is expected to be loaded. Each crane works through its own packages in their order, from `nowS` on. */
export function loadTimes(q: SimQuery, atQuay: ReadonlySet<string>, aboard: ReadonlySet<string>, nowS: number): Map<string, number> {
  const out = new Map<string, number>()
  const byCrane = new Map<string, ReturnType<SimQuery['workPackages']>[number][]>()
  for (const p of q.workPackages()) {
    if (!atQuay.has(p.vesselId) || (p.completedAt !== null && p.completedAt <= nowS)) continue
    const key = `${p.vesselId}|${p.stsId}`
    const list = byCrane.get(key)
    if (list) list.push(p)
    else byCrane.set(key, [p])
  }
  for (const list of byCrane.values()) {
    list.sort((a, b) => a.seq - b.seq)
    let t = nowS
    let plannedEndS: number | null = null
    for (const p of list) {
      const [fromS, toS] = [p.predictedStartS ?? 0, p.predictedEndS ?? 0]
      const started = p.startedAt !== null && p.startedAt <= nowS
      // the way to the next bay, as planned
      if (!started) t = plannedEndS === null ? Math.max(t, fromS) : t + Math.max(0, fromS - plannedEndS)
      plannedEndS = toS
      const n = p.emptyReq ? p.emptyReq.count : p.containerIds.length
      if (n === 0) {
        t += Math.max(0, toS - fromS - (started ? nowS - p.startedAt! : 0))
        continue
      }
      const moveS = Math.max(1, (toS - fromS) / n)
      for (const id of p.containerIds) {
        if (aboard.has(id) !== (p.kind === 'discharge')) continue
        t += moveS
        if (p.kind === 'load') out.set(id, t)
      }
      // empties not picked yet at the engine's own time take their time too
      t += moveS * (n - p.containerIds.length)
    }
  }
  return out
}
