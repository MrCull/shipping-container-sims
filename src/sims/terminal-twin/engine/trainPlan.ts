/**
 * Which wagon place each box of a train gets (#564). Pure: used for the boxes a train brings and, through the `trainLoadPlan`
 * decision, for the boxes booked on it. The rules hold for every wagon type:
 *
 * - no wagon over its length or its weight;
 * - a top box only over a full bottom deck, 40 ft or longer, and no heavier than what stands under it;
 * - 20 ft boxes on a well wagon only at the bottom, in pairs.
 */
import type { ContainerSize } from '../scenario/types'
import type { ContainerState } from './state'
import { slotsOf, wagonSection, type RailLayout, type WagonPlace, type WagonSpec } from './railLayout'

export interface TrainBoxToPlace {
  containerId: string
  size: ContainerSize
  grossKg: number
}

export const trainBoxToPlace = (box: Readonly<ContainerState>): TrainBoxToPlace => ({ containerId: box.id, size: box.size, grossKg: box.props.tareKg + box.props.cargoKg })

export interface PlacedBox extends WagonPlace {
  containerId: string
}

/** The wagons of a train, each with the section (reach stacker) that works it. */
export interface TrainWagons {
  spec: WagonSpec
  wagons: number
  sectionOf: (wagon: number) => number
}

export const trainWagons = (layout: RailLayout, wagons: number): TrainWagons => ({ spec: layout.spec, wagons, sectionOf: (w) => wagonSection(layout, w) })

/**
 * Give the boxes places in the order given, so the first ones never lose theirs to a later one; a box that fits nowhere is
 * left out. The sections get an even number of boxes, so that the stackers finish together.
 */
export function placeOnTrain(train: TrainWagons, boxes: readonly TrainBoxToPlace[]): PlacedBox[] {
  return train.spec.deckSlots.length > 1 ? placeInWells(train, boxes) : placeOnFlats(train, boxes)
}

function counter(train: TrainWagons) {
  const n = new Map<number, number>()
  for (let w = 0; w < train.wagons; w++) n.set(train.sectionOf(w), 0)
  return {
    /** Wagons in the order to try: of the section with the fewest boxes first. */
    order: (): number[] => Array.from({ length: train.wagons }, (_, w) => w).sort((a, b) => n.get(train.sectionOf(a))! - n.get(train.sectionOf(b))! || a - b),
    add: (wagon: number, boxes: number) => n.set(train.sectionOf(wagon), n.get(train.sectionOf(wagon))! + boxes),
  }
}

function placeOnFlats(train: TrainWagons, boxes: readonly TrainBoxToPlace[]): PlacedBox[] {
  const slots = train.spec.deckSlots[0]
  const used = Array.from({ length: train.wagons }, () => new Array<boolean>(slots).fill(false))
  const load = new Array<number>(train.wagons).fill(0)
  const sections = counter(train)
  const out: PlacedBox[] = []
  for (const box of boxes) {
    const span = slotsOf(box.size)
    let best: { wagon: number; slot: number; left: number } | null = null
    for (const wagon of sections.order()) {
      if (load[wagon] + box.grossKg > train.spec.maxKg) continue
      const free = used[wagon].filter((u) => !u).length
      const slot = Array.from({ length: slots - span + 1 }, (_, s) => s).find((s) => !used[wagon].slice(s, s + span).some(Boolean))
      if (slot === undefined) continue
      // a 20 ft box fills up a wagon that is already begun, so that the empty ones stay free for 40 ft boxes
      if (best && (span > 1 || free >= best.left)) continue
      best = { wagon, slot, left: free }
      if (span > 1) break
    }
    if (!best) continue
    for (let s = best.slot; s < best.slot + span; s++) used[best.wagon][s] = true
    load[best.wagon] += box.grossKg
    sections.add(best.wagon, 1)
    out.push({ containerId: box.containerId, wagon: best.wagon, deck: 0, slot: best.slot })
  }
  return out
}

interface WellLoad {
  bottom: TrainBoxToPlace[]
  top?: TrainBoxToPlace
}

const kgOf = (list: readonly TrainBoxToPlace[]): number => list.reduce((sum, b) => sum + b.grossKg, 0)

/** Boxes in the order given, each if a load with all taken so far exists; heavy boxes go to the bottom, light ones on top. */
function placeInWells(train: TrainWagons, boxes: readonly TrainBoxToPlace[]): PlacedBox[] {
  let taken: TrainBoxToPlace[] = []
  let load: WellLoad[] = []
  for (const box of boxes) {
    const next = wellLoads(train, [...taken, box])
    if (!next) continue
    taken = [...taken, box]
    load = next
  }
  const sections = counter(train)
  const free = new Set(Array.from({ length: train.wagons }, (_, w) => w))
  return load.flatMap(({ bottom, top }) => {
    const wagon = sections.order().find((w) => free.has(w))!
    free.delete(wagon)
    sections.add(wagon, bottom.length + (top ? 1 : 0))
    return [...bottom.map((b, slot) => ({ containerId: b.containerId, wagon, deck: 0, slot })), ...(top ? [{ containerId: top.containerId, wagon, deck: 1, slot: 0 }] : [])]
  })
}

/** All these boxes on well wagons, with as few long boxes at the bottom as will carry the others; null if they do not fit. */
function wellLoads(train: TrainWagons, boxes: readonly TrainBoxToPlace[]): WellLoad[] | null {
  const heavyFirst = (a: TrainBoxToPlace, b: TrainBoxToPlace) => b.grossKg - a.grossKg || (a.containerId < b.containerId ? -1 : 1)
  const small = boxes.filter((b) => b.size === '20').sort(heavyFirst)
  const long = boxes.filter((b) => b.size !== '20').sort(heavyFirst)
  const pairs: TrainBoxToPlace[][] = []
  for (let i = 0; i < small.length; i += 2) pairs.push(small.slice(i, i + 2))
  for (let below = Math.max(0, Math.ceil((long.length - pairs.length) / 2)); below <= long.length && pairs.length + below <= train.wagons; below++) {
    const loads: WellLoad[] = [...pairs, ...long.slice(0, below).map((b) => [b])].map((bottom) => ({ bottom }))
    // the heaviest box for the top on the bottom that leaves the least of its weight limit unused, and so on
    const carriers = loads.filter((l) => l.bottom.length === 2 || l.bottom[0].size !== '20').sort((a, b) => kgOf(b.bottom) - kgOf(a.bottom))
    const fits = long.slice(below).every((b) => {
      const under = carriers.find((l) => !l.top && b.grossKg <= kgOf(l.bottom) && b.grossKg + kgOf(l.bottom) <= train.spec.maxKg)
      if (under) under.top = b
      return under !== undefined
    })
    if (fits && loads.every((l) => kgOf(l.bottom) <= train.spec.maxKg)) return loads
  }
  return null
}

/** What is wrong with a load plan (empty = nothing): the rules at the top of this file. */
export function trainPlanProblems(train: TrainWagons, boxes: ReadonlyMap<string, TrainBoxToPlace>, placed: readonly PlacedBox[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  const byWagon = new Map<number, { p: PlacedBox; b: TrainBoxToPlace }[]>()
  for (const p of placed) {
    const b = boxes.get(p.containerId)
    if (!b) out.push(`${p.containerId} is not one of the boxes`)
    else if (seen.has(p.containerId)) out.push(`${p.containerId} has two places`)
    else if (p.wagon < 0 || p.wagon >= train.wagons || !(p.deck in train.spec.deckSlots) || p.slot < 0 || p.slot + slotsOf(b.size) > train.spec.deckSlots[p.deck]) out.push(`${p.containerId} has a place that does not exist`)
    else byWagon.set(p.wagon, [...(byWagon.get(p.wagon) ?? []), { p, b }])
    seen.add(p.containerId)
  }
  for (const [wagon, on] of byWagon) {
    const name = `wagon ${wagon + 1}`
    if (on.reduce((n, x) => n + x.b.grossKg, 0) > train.spec.maxKg) out.push(`${name} is over its weight`)
    for (const deck of train.spec.deckSlots.keys()) {
      const taken = new Set<number>()
      for (const { p, b } of on.filter((x) => x.p.deck === deck))
        for (let s = p.slot; s < p.slot + slotsOf(b.size); s++) {
          if (taken.has(s)) out.push(`${name} has two boxes in one place`)
          taken.add(s)
        }
      if (deck === 0) continue
      const above = on.filter((x) => x.p.deck === deck)
      if (above.length === 0) continue
      const under = on.filter((x) => x.p.deck === deck - 1)
      if (under.reduce((n, x) => n + slotsOf(x.b.size), 0) < train.spec.deckSlots[deck - 1]) out.push(`${name} has a top box over an empty place`)
      if (above.some((x) => x.b.size === '20')) out.push(`${name} has a 20 ft box on top`)
      if (above.reduce((n, x) => n + x.b.grossKg, 0) > under.reduce((n, x) => n + x.b.grossKg, 0)) out.push(`${name} is heavier at the top`)
    }
  }
  return out
}
