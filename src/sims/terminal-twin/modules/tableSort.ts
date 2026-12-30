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
