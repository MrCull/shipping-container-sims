/**
 * The user guide (`docs/user-guide.md`) names everything the app offers, by the name on screen. A new overlay, view, shortcut,
 * strategy, setting, sound, scenario or test bench fails here until the guide has it. Most lists come from the code; the Dashboard tabs, chart groups and
 * figures are named here, so add a new one by hand.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DECISION_POINT_IDS, strategies } from '../engine'
import { catalogues, t, type MessageKey } from '../i18n/messages'
import { BAY_VIEW_MODES } from '../modules/bayView'
import { COLOUR_BY_MODES, ROB_DISPLAY_MODES } from '../modules/colourBy'
import { GATE_VIEWS } from '../modules/gateBookings'
import { parseGuide, type GuideBlock } from '@/utils/guideText'
import { stripItems } from '../modules/kpiStrip'
import { OVERLAY_KEYS } from '../modules/overlays'
import { SETUP_TABS } from '../modules/setupTabs'
import { samples } from '../modules/soundSettings'
import { SHORTCUT_HELP, TOUCH_HELP } from '../modules/shortcuts'
import { SPEEDS } from '../modules/twinController'
import { VIEW_PRESETS } from '../modules/viewPresets'
import { FIXTURE_GROUPS, fixtureCopy } from '../scenario/fixtures/definitions'
import { VESSEL_CLASSES } from '../scenario/vesselClasses'
import { DAY_NAMES, TERMINAL_CATALOGUE } from '../terminals/catalogue'
import { presets } from '../terminals/presets'

const text = readFileSync(new URL('../docs/user-guide.md', import.meta.url), 'utf8')
const blocks = parseGuide(text)

/** The text under a heading, up to the next heading of the same level or above. */
function section(title: string): string {
  const lines = text.split('\n')
  const from = lines.findIndex((l) => /^#+ /.test(l) && l.replace(/^#+ /, '') === title)
  expect(from, `heading "${title}"`).toBeGreaterThanOrEqual(0)
  const level = lines[from].indexOf(' ')
  const rest = lines.slice(from + 1)
  const end = rest.findIndex((l) => /^#+ /.test(l) && l.indexOf(' ') <= level)
  return (end < 0 ? rest : rest.slice(0, end)).join('\n')
}
const missing = (title: string, names: string[]): string[] => {
  const s = section(title)
  return names.filter((n) => !s.includes(n))
}
const names = (ids: readonly string[], prefix: string): string[] => ids.map((id) => t(`${prefix}.${id}` as MessageKey))

describe('user guide', () => {
  it('every link inside it leads to a heading, and no two headings share an anchor', () => {
    const ids = blocks.flatMap((b) => (b.kind === 'heading' ? [b.id] : []))
    expect(new Set(ids).size).toBe(ids.length)
    const links = [...text.matchAll(/\]\(#([^)]+)\)/g)].map((m) => m[1])
    expect(links.filter((id) => !ids.includes(id))).toEqual([])
  })

  it('every row of a table has as many cells as its head', () => {
    const tables = blocks.filter((b): b is GuideBlock & { kind: 'table' } => b.kind === 'table')
    expect(tables.flatMap((b) => b.rows.filter((r) => r.length !== b.head.length))).toEqual([])
  })

  it('has every terminal, version and day', () => {
    const rows = TERMINAL_CATALOGUE.flatMap((term) => term.versions.flatMap((v) => v.scenarios.map((s) => `| ${t(term.name)} | ${t(v.label)} | ${t(DAY_NAMES[s.day])} |`)))
    expect(missing('Terminals and scenarios', rows)).toEqual([])
  })

  it('compares the terminals with the figures they run with', () => {
    const rows = section('How the terminals differ').split('\n').map((l) => l.split('|').slice(1, -1).map((c) => c.trim()))
    const row = (name: string) => rows.find((r) => r[0] === name)!.slice(1)
    const lead = (cells: string[]) => cells.map((c) => Number(/^(?:About )?([\d,]+)/.exec(c)?.[1].replace(',', '') ?? 0))
    const runs = ['Small automated', 'TTI Algeciras baseline', 'TTI Algeciras 2028, normal day', 'London Gateway, normal day'].map((name) => presets[name]())
    const landShuttles = runs.map((c) => c.landside?.handover?.carriers ?? 0)
    expect(lead(row('Quay'))).toEqual(runs.map((c) => c.quay.lengthM))
    expect(lead(row('Quay cranes'))).toEqual(runs.map((c) => c.sts.length))
    expect(lead(row('Yard blocks'))).toEqual(runs.map((c) => c.yard!.blocks.length))
    expect(lead(row('Yard cranes'))).toEqual(runs.map((c) => c.yard!.blocks.length * (c.yard!.ascsPerBlock ?? 1)))
    expect(lead(row('Shuttle carriers'))).toEqual(runs.map((c, i) => c.shcs!.length + landShuttles[i]))
    expect(lead(row('Gate lanes in and out'))).toEqual(runs.map((c) => c.landside!.gate!.inLanes))
    expect(lead(row('Trains a day'))).toEqual(runs.map((c) => c.rail?.timetable.length ?? 0))
    expect(lead(row('Yard at the start'))).toEqual(runs.map((c) => c.yardStart!.targetPct))
  })

  it('has every setting, by its label in the settings window', () => {
    const files = readdirSync(new URL('../components/setup/', import.meta.url)).filter((f) => /^(Setup|Vessel|Decision).*\.vue$/.test(f)).map((f) => `setup/${f}`)
    const keys = [...files, 'modals/SetupDialog.vue'].flatMap((f) => {
      const source = readFileSync(new URL(`../components/${f}`, import.meta.url), 'utf8')
      return [...source.matchAll(/(?:<(?:span|th|option|legend)[^>]*>\s*\{\{ |<input[^>]*>\s*\{\{ |\blabel: )(?:t\()?'((?:setup|vessels)\.[\w.-]+)'/g)].map((m) => m[1])
    })
    expect(keys.length).toBeGreaterThan(60)
    // choices whose keys are built from a value, so the pattern above cannot see them
    const choices = (Object.keys(catalogues.en) as MessageKey[]).filter((k) => /^setup\.(?:modes|planning\.arrivalStow|yard\.start|decisions\.(?:mode|delay))\.[\w-]+$/.test(k) && k !== 'setup.modes.note')
    expect(choices.length).toBeGreaterThan(14)
    const s = `${section('Settings')}\n${section('Decision points')}`.toLowerCase()
    const label = (key: string) => t(key as MessageKey).replace(/ \(\{unit\}\)$/, '').toLowerCase()
    // not settings: the plan's caption and the name of the scenario in the footer, the column of the remove button; and labels made up of a value
    const skip = (k: string) => ['setup.plan.title', 'setup.footer.selected', 'vessels.col.remove'].includes(k) || label(k).includes('{')
    const labels = [...new Set([...keys, ...choices])].filter((k) => !skip(k)).map(label)
    // a label is the first cell of a row, a heading or bold. One that two machines share (Gantry speed) needs a row for each
    const found = (l: string) => s.split(`| ${l} |`).length + s.split(`**${l}`).length + s.split(`# ${l}\n`).length - 3
    expect([...new Set(labels)].filter((l) => found(l) < labels.filter((x) => x === l).length)).toEqual([])
  })

  it('has every sound', () => {
    expect(missing('Sound', names(samples, 'sounds').map((n) => `| ${n} |`))).toEqual([])
  })

  it('has every test bench with what it shows, under its group', () => {
    for (const g of FIXTURE_GROUPS) {
      const rows = Object.values(fixtureCopy).filter((c) => c.group === g.id).map((c) => `| ${c.name} | ${c.summary} |`)
      expect(missing(g.title, rows), g.title).toEqual([])
    }
  })

  it('has every key and gesture', () => {
    expect(missing('Keyboard shortcuts', SHORTCUT_HELP.map((r) => `| \`${t(r.keys)}\` |`))).toEqual([])
    expect(missing('Moving around', TOUCH_HELP.map((r) => `| ${t(r.keys)} | ${t(r.action)} |`))).toEqual([])
  })

  it('has every decision point with all its strategies', () => {
    expect(missing('Decision points', DECISION_POINT_IDS.map((id) => `\n| \`${id}\` | `))).toEqual([])
    const rows = section('Strategies').split('\n').flatMap((l) => /^\| `(\w+)` \| `([\w-]+)` \| \S/.exec(l)?.slice(1).join(' ') ?? [])
    for (const id of DECISION_POINT_IDS) {
      const named = rows.filter((r) => r.startsWith(`${id} `)).map((r) => r.split(' ')[1])
      expect([...named].sort(), id).toEqual(Object.keys(strategies[id].strategies).sort())
      expect(named[0], `${id}: the default comes first`).toBe(strategies[id].default)
    }
  })

  it('has every overlay, colour mode, view, speed, figure and ship size', () => {
    expect(missing('Overlays', names(OVERLAY_KEYS, 'overlays'))).toEqual([])
    expect(missing('Colour by', names(COLOUR_BY_MODES, 'colourBy.mode').map((n) => `| ${n} |`))).toEqual([])
    expect(missing('Moving around', names(VIEW_PRESETS, 'view').map((n) => `**${n}**`))).toEqual([])
    expect(SPEEDS.filter((n) => !new RegExp(`(?<![\\d,])${n.toLocaleString('en-GB')}(?![\\d,]\\d)(?!\\d)`).test(section('Controlling time')))).toEqual([])
    expect(missing('Display menu', [t('topbar.rob'), ...ROB_DISPLAY_MODES])).toEqual([])
    expect(missing('Ships', Object.values(VESSEL_CLASSES).map((c) => `${c.label} (${c.loaM} m)`))).toEqual([])
    const all = { movesDone: 1, vesselsDone: 1, grossMovesPerHour: 1, netMovesPerHour: 1, shcBusyPct: 1, shcEmptyTravelRatio: 1, ascUtilisationPct: 1, yardFillPct: 1, wtpDwellS: 1 }
    const strip = stripItems(all as Parameters<typeof stripItems>[0]).map((i) => `| ${t(i.labelKey)} |`)
    expect(strip).toHaveLength(9)
    expect(missing('KPI strip', strip)).toEqual([])
  })

  it('has every tab and view of the windows', () => {
    const headings = blocks.flatMap((b) => (b.kind === 'heading' ? [b.text] : []))
    for (const name of [...names(SETUP_TABS, 'setup.section'), ...names(BAY_VIEW_MODES, 'bayViewer.mode')]) expect(headings).toContain(name)
    expect(missing('Gatehouse and truck bookings', names(GATE_VIEWS, 'gatehouse.view').map((n) => `| ${n} |`))).toEqual([])
    const tabs = ['info.overview.tab', 'info.all.path', 'info.yard.name', 'info.train.trains', 'dashboard.tab.charts', 'dashboard.tab.report'] as const
    expect(missing('Dashboard', tabs.map((k) => `| ${t(k)} |`))).toEqual([])
    expect(missing('Charts', names(['quay', 'horizontal', 'yard', 'landside', 'handlers'], 'dashboard.group'))).toEqual([])
  })
})
