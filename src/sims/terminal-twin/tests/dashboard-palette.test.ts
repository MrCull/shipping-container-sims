/**
 * Dashboard palette (seam: dashboardPalette module). The categorical steps were
 * validated with the dataviz skill's validate_palette.js (dark mode, on
 * #1a1a19): all checks PASS (worst adjacent CVD dE 8.4, normal vision 19.3).
 * This test pins those exact validated values and the non-colour channels.
 */
import { describe, expect, it } from 'vitest'
import {
  MAX_SERIES,
  PHASE_COLOURS,
  PHASE_PATTERNS,
  SERIES_COLOURS,
  chartPalette,
  SERIES_DASHES,
  SERIES_SYMBOLS,
  SURFACE,
  seriesStyle,
} from '../modules/dashboardPalette'

describe('dashboard palette', () => {
  it('is exactly the validated dark categorical set, in order', () => {
    expect([...SERIES_COLOURS].join(',')).toBe('#3987e5,#d95926,#199e70,#c98500,#d55181,#008300,#9085e9,#e66767')
  })

  it('stands out from the dark surface it is drawn on (3:1 or more)', () => {
    const light = (hex: string): number => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    for (const c of SERIES_COLOURS) expect((light(c) + 0.05) / (light(SURFACE) + 0.05), c).toBeGreaterThanOrEqual(3)
  })

  it('has the validated light set for the light theme, with the same slots and phases', () => {
    const light = chartPalette('light')
    expect(light.surface).toBe('#fcfcfb')
    expect(light.series.join(',')).toBe('#2a78d6,#eb6834,#1baf7a,#eda100,#e87ba4,#008300,#6250d6,#e34948')
    expect(light.series).toHaveLength(MAX_SERIES)
    expect(Object.values(light.phases)).toEqual(light.series.slice(0, 7))
    expect(seriesStyle(0, 'light').colour).toBe('#2a78d6')
    expect(seriesStyle(0, 'light').symbol).toBe(seriesStyle(0).symbol)
    expect(chartPalette().series).toBe(SERIES_COLOURS)
    expect(chartPalette('dark').phases).toBe(PHASE_COLOURS)
  })

  it('gives every series slot a distinct marker symbol as well as a colour', () => {
    expect(new Set(SERIES_SYMBOLS).size).toBe(MAX_SERIES)
    expect(SERIES_DASHES).toHaveLength(MAX_SERIES)
    // neighbours also differ in dash so adjacent lines are never colour-only
    for (let i = 1; i < MAX_SERIES; i++) expect(SERIES_DASHES[i]).not.toBe(SERIES_DASHES[i - 1])
  })

  it('assigns styles by slot and clamps beyond the last', () => {
    expect(seriesStyle(0).colour).toBe('#3987e5')
    expect(seriesStyle(99).colour).toBe(SERIES_COLOURS[MAX_SERIES - 1])
  })

  it('gives every Gantt phase a distinct colour and a distinct pattern', () => {
    const colours = Object.values(PHASE_COLOURS)
    expect(new Set(colours).size).toBe(colours.length)
    // the first seven validated slots, in order (validated as a set with the skill's script)
    expect(colours).toEqual(SERIES_COLOURS.slice(0, colours.length))
    const patterns = Object.values(PHASE_PATTERNS).map((p) => `${p.symbol}/${p.rotation}`)
    expect(new Set(patterns).size).toBe(patterns.length)
  })
})
