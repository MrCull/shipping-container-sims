/** Lookups that take a shorter way than the plain one must give the same answer, or event logs change. */
import { describe, expect, it } from 'vitest'
import { buildLaneGraph, createSimulation, shortestPath, type LaneGraph } from '../engine'
import { earliestStartAmong, startFinder, type Reservation } from '../engine/reservations'
import { fixtures } from '../scenario/fixtures'
import { presets, SMALL_PRESET_NAME } from '../terminals/presets'

describe('shortestPath', () => {
  /** Length of the shortest way from a node to every other: every edge, over and over, until nothing gets shorter. */
  const lengths = (graph: LaneGraph, from: string): Map<string, number> => {
    const at = new Map([[from, 0]])
    for (let changed = true; changed; ) {
      changed = false
      for (const [id, m] of [...at])
        for (const e of graph.out[id]) {
          const next = m + (e.costM ?? e.lengthM)
          if (next < (at.get(e.to) ?? Infinity) - 1e-9) {
            at.set(e.to, next)
            changed = true
          }
        }
    }
    return at
  }

  it('finds the shortest way, the same one whatever was asked before', () => {
    const config = presets[SMALL_PRESET_NAME]()
    const graph = buildLaneGraph(config)
    const ids = Object.keys(graph.nodes)
    const pick = (n: number) => Array.from({ length: n }, (_, i) => ids[Math.floor(((i + 0.5) * ids.length) / n)])
    for (const from of pick(6)) {
      const plain = lengths(graph, from)
      for (const to of pick(12)) {
        const path = shortestPath(graph, from, to)
        // a graph of its own: nothing was asked of it yet
        expect(path, `${from} to ${to}`).toEqual(shortestPath({ ...graph }, from, to))
        if (path === null) expect(plain.has(to)).toBe(false)
        else {
          const m = path.slice(1).reduce((sum, id, i) => {
            const e = graph.out[path[i]].find((x) => x.to === id)!
            return sum + (e.costM ?? e.lengthM)
          }, 0)
          expect(m, `${from} to ${to}`).toBeCloseTo(plain.get(to)!, 6)
        }
      }
    }
  })
})

describe('reservations', () => {
  it('gives those after an id as the whole list would, all through a run', () => {
    const sim = createSimulation(fixtures['train-with-cassettes'])
    let last = -1
    let seen = 0
    sim.subscribe(() => {
      const fresh = sim.query.reservationsAfter(last)
      expect(fresh).toEqual(sim.query.reservations().filter((r) => r.id > last))
      seen += fresh.length
      last = fresh.at(-1)?.id ?? last
    })
    sim.runUntil({ time: 9000 })
    expect(seen).toBeGreaterThan(100)
  })

  it('finds the same start from a later time on as a new search', () => {
    const held: Reservation[] = [[0, 10], [14, 20], [21, 30]].map(([from, to], id) => ({ id, zone: id === 1 ? 'B' : 'A', holder: 'X', from, to }))
    const windows = [{ zone: 'A', from: 0, to: 2 }, { zone: 'B', from: 1, to: 5 }]
    const find = startFinder(held, windows, 0)
    const starts = Array.from({ length: 40 }, (_, t) => find(t))
    expect(starts).toEqual(starts.map((_, t) => earliestStartAmong(held, windows, t)))
    expect(starts[0]).toBe(19)
    expect(starts[20]).toBe(30)
  })
})
