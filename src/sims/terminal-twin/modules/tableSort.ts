/** Which column a table of the info window is sorted by. A click on a column sorts by it; a second one turns it round. */
export interface TableSort<Column extends string> {
  column: Column
  /** From high to low. */
  down: boolean
}

/** The sort after a click on `column`. Figures start with the highest; `namesUp` are the columns that start with the lowest (names, numbers). */
export const clickColumn = <Column extends string>(now: TableSort<Column>, column: Column, namesUp: readonly Column[] = []): TableSort<Column> => ({
  column,
  down: now.column === column ? !now.down : !namesUp.includes(column),
})

/**
 * `rows` by a figure, `down` from high to low. `figure` null: the rows' own order (names, numbers), reversed when `down`.
 * Level rows keep their own order, and a row without the figure (shown as a dash) stands last either way.
 */
export function sortRows<Row>(rows: readonly Row[], figure: ((row: Row) => number | null) | null, down: boolean): Row[] {
  if (!figure) return down ? [...rows].reverse() : [...rows]
  return rows
    .map((row) => ({ row, n: figure(row) }))
    .sort((a, b) => (a.n === null || b.n === null ? Number(a.n === null) - Number(b.n === null) : down ? b.n - a.n : a.n - b.n))
    .map((r) => r.row)
}
