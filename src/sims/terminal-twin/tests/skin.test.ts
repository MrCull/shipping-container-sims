import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { chartPalette, SURFACE } from '../modules/dashboardPalette'
import { DATA_PALETTE, DWELL_PALETTE, LENGTH_PALETTE, RAMP_PALETTE } from '../modules/colourBy'

/**
 * Terminal Twin skin (#122): every component takes its colours and fonts from the `--tt-*` tokens in `skin.css`,
 * and the text/surface pairs of the panels meet WCAG AA.
 */
const root = join(__dirname, '..')
const skin = readFileSync(join(root, 'skin.css'), 'utf8')

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.(vue|css)$/.test(name)) out.push(p)
  }
  return out
}

const surfaceFiles = [...walk(join(root, 'components')), join(root, 'TerminalTwin.vue')]

/** The token block of a theme: `skin.css` marks them `@theme dark`, `@theme light`, `@theme end`. */
function themeBlock(theme: 'dark' | 'light'): string {
  const start = skin.indexOf(`/* @theme ${theme} */`)
  const end = skin.indexOf(theme === 'dark' ? '/* @theme light */' : '/* @theme end */')
  if (start < 0 || end < start) throw new Error(`no @theme ${theme} block in skin.css`)
  return skin.slice(start, end)
}

/** The tokens of a theme: the dark block defines every token, the light block overrides the colours. */
function tokens(theme: 'dark' | 'light' = 'dark'): Map<string, string> {
  const map = new Map<string, string>()
  for (const block of theme === 'dark' ? [themeBlock('dark')] : [themeBlock('dark'), themeBlock('light')]) {
    for (const m of block.matchAll(/(--tt-[\w-]+)\s*:\s*([^;]+);/g)) map.set(m[1]!, m[2]!.trim())
  }
  return map
}

/** Style blocks only (template text may legitimately hold '#' characters). */
function styleOf(file: string): string {
  const text = readFileSync(file, 'utf8')
  if (file.endsWith('.css')) return text
  return [...text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n')
}

/** Blanks CSS comments, keeping their newlines so line numbers still match: a ticket reference such as `(#161)` in a comment is not a colour. */
function withoutComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' ')).replace(/(^|[^:])\/\/.*$/gm, '$1')
}

describe('skin tokens', () => {
  it('leaves no ad-hoc colours, fonts or global tokens in Terminal Twin components', () => {
    const offenders: string[] = []
    for (const file of surfaceFiles) {
      withoutComments(styleOf(file))
        .split('\n')
        .forEach((line, i) => {
          const at = `${relative(root, file)}:${i + 1}`
          if (/#[0-9a-fA-F]{3,8}\b/.test(line) || /\b(rgba?|hsla?)\(/.test(line)) offenders.push(`${at} colour: ${line.trim()}`)
          if (/font-family\s*:/.test(line) && !/font-family\s*:\s*var\(--tt-font(-mono)?\)/.test(line)) offenders.push(`${at} font: ${line.trim()}`)
          if (/var\(--(color|font)-/.test(line)) offenders.push(`${at} global token: ${line.trim()}`)
        })
    }
    expect(offenders).toEqual([])
  })

  it('ignores ticket references in CSS comments', () => {
    const css = '/* wide dialog (#161) */\n.a { color: var(--tt-text); } // see #abc\n.b { color: #fff; }'
    const lines = withoutComments(css).split('\n')
    expect(lines.filter((l) => /#[0-9a-fA-F]{3,8}\b/.test(l))).toEqual(['.b { color: #fff; }'])
  })

  it('defines Inter as the UI font and one accent, with amber and red apart', () => {
    const t = tokens()
    expect(t.get('--tt-font')).toMatch(/^'Inter'/)
    expect(t.get('--tt-accent')).toBeDefined()
    expect(t.get('--tt-warn')).not.toBe(t.get('--tt-accent'))
    expect(t.get('--tt-danger')).not.toBe(t.get('--tt-warn'))
  })

  it('keeps the chart surface of the dashboard palette in step with the token, in both themes', () => {
    expect(tokens('dark').get('--tt-chart-surface')).toBe(SURFACE)
    expect(tokens('dark').get('--tt-surface-raised')).toBe(SURFACE)
    expect(tokens('dark').get('--tt-chart-surface')).toBe(chartPalette('dark').surface)
    expect(tokens('light').get('--tt-chart-surface')).toBe(chartPalette('light').surface)
  })

  it('the light theme only overrides tokens the dark theme defines, and is applied from <html>', () => {
    const dark = tokens('dark')
    const light = [...themeBlock('light').matchAll(/(--tt-[\w-]+)\s*:/g)].map((m) => m[1]!)
    expect(light.length).toBeGreaterThan(20)
    expect(light.filter((name) => !dark.has(name))).toEqual([])
    expect(themeBlock('light')).toMatch(/html\[data-tt-theme='light'\] \.terminal-twin/)
  })

  it('keeps the colour-by categorical and ramp palettes in step with the --tt-data-N and --tt-ramp-N tokens', () => {
    const t = tokens()
    expect(DATA_PALETTE.map((_, i) => t.get(`--tt-data-${i}`))).toEqual([...DATA_PALETTE])
    expect(RAMP_PALETTE.map((_, i) => t.get(`--tt-ramp-${i}`))).toEqual([...RAMP_PALETTE])
    expect(DWELL_PALETTE.map((_, i) => t.get(`--tt-dwell-${i}`))).toEqual([...DWELL_PALETTE])
    expect(LENGTH_PALETTE.map((_, i) => t.get(`--tt-length-${i}`))).toEqual([...LENGTH_PALETTE])
    expect([...t.keys()].filter((k) => /^--tt-dwell-\d+$/.test(k))).toHaveLength(DWELL_PALETTE.length)
    expect([...t.keys()].filter((k) => /^--tt-length-\d+$/.test(k))).toHaveLength(LENGTH_PALETTE.length)
    // no extra numbered token without a palette entry
    expect([...t.keys()].filter((k) => /^--tt-data-\d+$/.test(k))).toHaveLength(DATA_PALETTE.length)
    expect([...t.keys()].filter((k) => /^--tt-ramp-\d+$/.test(k))).toHaveLength(RAMP_PALETTE.length)
  })

  it('is scoped to Terminal Twin (never the :root of the other sims)', () => {
    expect(skin).not.toMatch(/:root/)
    expect(skin).toMatch(/\.terminal-twin/)
  })
})

type Rgb = [number, number, number]
function parseColour(value: string): { rgb: Rgb; a: number } {
  const hex = /^#([0-9a-f]{6})$/i.exec(value)
  if (hex) {
    const n = parseInt(hex[1]!, 16)
    return { rgb: [(n >> 16) & 255, (n >> 8) & 255, n & 255], a: 1 }
  }
  const rgba = /^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/.exec(value)
  if (rgba) return { rgb: [Number(rgba[1]), Number(rgba[2]), Number(rgba[3])], a: Number(rgba[4]) }
  throw new Error(`unparsable colour ${value}`)
}
const lin = (c: number): number => {
  const s = c / 255
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}
const lum = ([r, g, b]: Rgb): number => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
const contrast = (a: Rgb, b: Rgb): number => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}
const over = (top: { rgb: Rgb; a: number }, under: Rgb): Rgb => top.rgb.map((c, i) => Math.round(c * top.a + under[i]! * (1 - top.a))) as Rgb

describe.each(['dark', 'light'] as const)('WCAG AA on the panels (%s theme)', (theme) => {
  const t = tokens(theme)
  const colour = (name: string) => parseColour(t.get(name) ?? '')
  // The scene behind a panel is anything from the near-black night sea to white sky.
  const backdrops: Rgb[] = [
    [0, 0, 0],
    [255, 255, 255],
    [10, 58, 85],
  ]

  for (const surface of ['--tt-panel', '--tt-surface']) {
    for (const text of ['--tt-text', '--tt-text-muted', '--tt-accent', '--tt-warn', '--tt-danger', '--tt-success']) {
      it(`${text} on ${surface} is at least 4.5:1`, () => {
        for (const bg of backdrops) {
          expect(contrast(colour(text).rgb, over(colour(surface), bg))).toBeGreaterThanOrEqual(4.5)
        }
      })
    }
  }

  it('the panel lets a little of the scene through and never blurs the canvas behind it', () => {
    const panel = colour('--tt-panel')
    expect(panel.a).toBeGreaterThan(0.9)
    expect(panel.a).toBeLessThan(1)
    // A backdrop blur over the canvas is filtered again on every drawn frame: costly on integrated graphics.
    for (const file of surfaceFiles) expect(readFileSync(file, 'utf8'), file).not.toMatch(/backdrop-filter:\s*(?!none)/)
  })

  it('text on the accent and status fills is at least 4.5:1', () => {
    expect(contrast(colour('--tt-on-accent').rgb, colour('--tt-accent').rgb)).toBeGreaterThanOrEqual(4.5)
    expect(contrast(colour('--tt-text').rgb, colour('--tt-warn-bg').rgb)).toBeGreaterThanOrEqual(4.5)
    expect(contrast(colour('--tt-warn').rgb, colour('--tt-warn-bg').rgb)).toBeGreaterThanOrEqual(4.5)
    expect(contrast(colour('--tt-danger').rgb, colour('--tt-danger-bg').rgb)).toBeGreaterThanOrEqual(4.5)
  })
})
