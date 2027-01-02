/**
 * How the drawing of the track (`TrackDrawing.vue`) breaks a train into rows, so that a long one stays large enough to read: as few
 * rows as keep the scale above a minimum for the width there is. Every row has the same scale. Pure.
 */

/**
 * Most metres in a row for the width there is: at least 3.5 pixels a metre on a phone (a box may lose its text), 6.5 at 1,200 px, 8 at 2,460.
 * It rises smoothly, so that a wider page never takes more rows.
 */
const mostM = (widthPx: number): number => 63 + 0.1 * widthPx
/** Pixels a metre at most, for a short train. */
export const MAX_PX_M = 12

export interface TrackRow {
  /** Its first wagon (0 based) and how many it has. The locomotive stands ahead of the last row's. */
  first: number
  wagons: number
  /** The places beside these wagons: index in the whole row, and the middle from the start of this row (m). */
  places: { index: number; xM: number }[]
}

export interface TrackRows {
  rows: TrackRow[]
  /** Width of every row (m), and its scale. */
  widthM: number
  pxPerM: number
  /** Room for one place beside the track (m): the least of all rows. */
  placeM: number
}

export function trackRows(o: { wagons: number; pitchM: number; locoM: number; places: number; widthPx: number }): TrackRows {
  const widthOf = (per: number, n: number): number => Math.max(n > 1 ? per * o.pitchM : 0, (o.wagons - per * (n - 1)) * o.pitchM + o.locoM)
  let per = o.wagons
  let widthM = widthOf(per, 1)
  for (let n = 2; n <= o.wagons && widthM > mostM(o.widthPx); n++) {
    // the last row also holds the locomotive, so it may have fewer wagons, but at least one
    for (let p = 1; p * (n - 1) < o.wagons; p++) {
      const w = widthOf(p, n)
      if (w < widthM) [per, widthM] = [p, w]
    }
  }

  const trainM = o.wagons * o.pitchM
  const rows: TrackRow[] = []
  let placeM = Infinity
  let index = 0
  for (let first = 0; first < o.wagons; first += per) {
    const wagons = Math.min(per, o.wagons - first)
    const endM = (first + wagons) * o.pitchM
    const own: number[] = []
    // a place goes with the wagons its middle is beside
    while (index < o.places && (((index + 0.5) * trainM) / o.places < endM || first + wagons === o.wagons)) own.push(index++)
    const cellM = (wagons * o.pitchM) / Math.max(1, own.length)
    if (own.length > 0) placeM = Math.min(placeM, cellM)
    rows.push({ first, wagons, places: own.map((i, k) => ({ index: i, xM: (k + 0.5) * cellM })) })
  }
  return { rows, widthM, pxPerM: Math.min(MAX_PX_M, o.widthPx / widthM), placeM }
}
