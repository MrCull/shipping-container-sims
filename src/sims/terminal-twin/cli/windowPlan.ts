/** The command line of `tt:window` (cli/window.ts), apart from the browser so a unit test can read it. */
import { parseArgs } from 'node:util'
import { DEFAULT_THEME, THEMES, type Theme } from '../store/themeStore'
import { UsageError } from './looksPlan'

export interface WindowShot {
  label: string
  scenario: string
  /** Sim time to run to, seconds. */
  time: number
  /** A machine to select first, so its inspector is open: `--open tt-open-info` then shows its page. */
  select?: string
  /** `data-testid`s clicked in this order: the button that opens the window, then any tabs in it. */
  open: string[]
  viewport: { width: number; height: number }
  theme: Theme
  scale: number
  /** A running dev server; none: one is started. */
  base?: string
}

function positive(name: string, text: string, max: number): number {
  const n = Number(text)
  if (!(n > 0 && n <= max)) throw new UsageError(`--${name} takes a number above 0, up to ${max}: "${text}"`)
  return n
}

export function planWindow(argv: readonly string[]): WindowShot {
  const { values, positionals } = parseArgs({
    args: [...argv],
    allowPositionals: true,
    options: {
      open: { type: 'string' },
      select: { type: 'string' },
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
  const open = values.open?.split(',').map((s) => s.trim()) ?? []
  if (open.some((id) => !id)) throw new UsageError(`Bad --open "${values.open}": expected <testid>[,<testid>...]`)
  const size = /^(\d+)x(\d+)$/.exec(values.size)
  if (!size) throw new UsageError(`Bad --size "${values.size}": expected <width>x<height>`)
  const theme = THEMES.find((t) => t === values.theme)
  if (!theme) throw new UsageError(`--theme takes ${THEMES.join(' or ')}`)
  return {
    label,
    scenario: values.scenario,
    time: positive('time', values.time, 1e9),
    open,
    viewport: { width: positive('size', size[1]!, 8000), height: positive('size', size[2]!, 8000) },
    theme,
    scale: positive('scale', values.scale, 4),
    ...(values.select && { select: values.select }),
    ...(values.base && { base: values.base.replace(/\/$/, '') }),
  }
}
