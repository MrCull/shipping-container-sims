import { describe, expect, it } from 'vitest'
import { clickColumn, sortRows } from '../modules/tableSort'

const ROWS = [
  { id: 'a', n: 2 },
  { id: 'b', n: null },
  { id: 'c', n: 5 },
  { id: 'd', n: 2 },
]
const ids = (down: boolean): string => sortRows(ROWS, (r) => r.n, down).map((r) => r.id).join('')

describe('a table that sorts', () => {
  it('keeps level rows in order and a row without the figure last, either way', () => {
    expect([ids(true), ids(false)]).toEqual(['cadb', 'adcb'])
  })

  it('leaves the order of the rows, or turns it round, without a figure', () => {
    expect(sortRows(ROWS, null, false)).toEqual(ROWS)
    expect(sortRows(ROWS, null, true).map((r) => r.id)).toEqual(['d', 'c', 'b', 'a'])
  })

  it('starts figures from the highest and names from the lowest, then turns round', () => {
    const first = clickColumn<'name' | 'n'>({ column: 'name', down: false }, 'n', ['name'])
    expect(first).toEqual({ column: 'n', down: true })
    expect(clickColumn(first, 'n', ['name']).down).toBe(false)
    expect(clickColumn(first, 'name', ['name']).down).toBe(false)
  })
})
