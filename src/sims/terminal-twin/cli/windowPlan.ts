/** The command line of `tt:window` (cli/window.ts), apart from the browser so a unit test can read it. */
import { parseArgs } from 'node:util'
import { DEFAULT_THEME, THEMES, type Theme } from '../store/themeStore'
import { UsageError } from './looksPlan'

export interface WindowSize {
  viewport: { width: number; height: number }
  /** One per theme. `name`: the file name without its extension, with theme and size added when there are several pictures. */
  pictures: { name: string; theme: Theme }[]
}

export interface WindowShot {
  label: string
  scenario: string
  /** Sim time to run to, seconds. */
  time: number
  /** Machine, ship or box selected before the clicks, for a window that opens from its inspector. */
  select?: string
  /** `data-testid`s clicked in this order: the button that opens the window, then any tabs in it. */
  open: string[]
  sizes: WindowSize[]
  scale: number
  /** A running dev server; none: one is started. */
  base?: string
}

function positive(name: string, text: string, max: number): number {
  const n = Number(text)
  if (!(n > 0 && n <= max)) throw new UsageError(`--${name} takes a number above 0, up to ${max}: "${text}"`)
  return n
}

/** The parts of a comma-separated option, each used once. */
function list(name: string, text: string): string[] {
  const parts = text.split(',').map((s) => s.trim())
  if (parts.some((s) => !s)) throw new UsageError(`Bad --${name} "${text}": expected one or more values with commas between them`)
  return parts
}

function sizeOf(text: string): WindowSize['viewport'] {
  const m = /^(\d+)x(\d+)$/.exec(text)
  if (!m) throw new UsageError(`Bad --size "${text}": expected <width>x<height>`)
  return { width: positive('size', m[1]!, 8000), height: positive('size', m[2]!, 8000) }
}

function themeOf(text: string): Theme {
  const theme = THEMES.find((t) => t === text)
  if (!theme) throw new UsageError(`--theme takes ${THEMES.join(' or ')}`)
  return theme
}

export function planWindow(argv: readonly string[]): WindowShot {
  const { values, positionals } = parseArgs({
    args: [...argv],
    allowPositionals: true,
    options: {
      select: { type: 'string' },
      open: { type: 'string' },
      scenario: { type: 'string', default: 'TTI Algeciras, peak day' },
      time: { type: 'string', default: '10800' },
      size: { type: 'string', default: '1440x900' },
      theme: { type: 'string', default: DEFAULT_THEME },
      scale: { type: 'string', default: '1' },
      base: { type: 'string' },
    },
  })
  const [label] = positionals
  if (!label || positionals.length > 1 || !/^[\w.-]+$/.test(label)) throw new UsageError('Give one label')
  const themes = [...new Set(list('theme', values.theme))].map(themeOf)
  const sizes = [...new Set(list('size', values.size))]
  const nameOf = (theme: Theme, size: string): string => (themes.length * sizes.length > 1 ? `${label}-${theme}-${size}` : label)
  return {
    label,
    scenario: values.scenario,
    time: positive('time', values.time, 1e9),
    ...(values.select && { select: values.select }),
    open: values.open === undefined ? [] : list('open', values.open),
    sizes: sizes.map((size) => ({ viewport: sizeOf(size), pictures: themes.map((theme) => ({ name: nameOf(theme, size), theme })) })),
    scale: positive('scale', values.scale, 4),
    ...(values.base && { base: values.base.replace(/\/$/, '') }),
  }
}
