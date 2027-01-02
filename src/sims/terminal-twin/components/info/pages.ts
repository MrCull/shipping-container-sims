/**
 * The registry of info pages: the only place that knows which pages exist. The window takes everything from it (title,
 * path, tabs, machine picker, query, component), so a new page is an entry here and nothing in `InfoWindow.vue`:
 *  - a machine type: an entry in `MACHINE_PAGES`, with its two components, its ids and its worker query;
 *  - its components: a name in `PageView` and an import in `pageComponents.ts`;
 *  - any other page: a case in `infoPageDef` (and a value in `modules/infoPages.ts` if there is none yet).
 * Links, tabs and path steps to it appear by themselves.
 */
import type { ScenarioConfig } from '../../scenario/types'
import { hasLandside } from '../../engine'
import { isPanel, type InfoPage, type InfoTarget, type MachineKind } from '../../modules/infoPages'
import type { QueryKind } from '../../worker/protocol'
import { yardCraneIds } from '../../modules/yardCranes'
import { trainIds, trainName } from '../../modules/trainText'
import { yardCraneNameOf } from '../../modules/yardCraneText'
import { t, type MessageKey } from '../../i18n/messages'

/** The components of the pages, by name: `pageComponents.ts` has them, so that a page can import this file for its links. */
export type PageView = 'OverviewPage' | 'ChartsHost' | 'ReportPage' | 'EquipmentPage' | 'QuayCranesPage' | 'QuayCranePage' | 'YardCranesPage' | 'YardCranePage' | 'ShuttlesPage' | 'ShuttlePage' | 'YardPage' | 'BlockPage' | 'TrainsPage' | 'TrainPage'

export interface InfoLinkTo {
  to: InfoPage
  label: string
}

export interface InfoPageDef {
  /** Gets the query's answer as `data`, and `id` on a machine page. */
  view: PageView
  title: string
  /** The pages above it, top first. */
  path: InfoLinkTo[]
  /** The Dashboard's tabs, and the key of the one it belongs to; none on a page of one machine or block. */
  tabs: InfoLinkTo[]
  tab?: InfoPage
  /** The pages beside it under that tab (itself included): the machine types. */
  subTabs?: InfoLinkTo[]
  /** The picker: the page of them all if there is one, then each machine (or block) in order. */
  machines: InfoLinkTo[]
  /** Worker query, asked with the display time as `at`; null when it needs none. */
  query: QueryKind | null
  /** Uses the whole width of the screen. */
  wide?: boolean
  /** What "Show in 3D" flies to. */
  entityId: string | null
}

interface MachinePages {
  /** "Quay cranes", "All quay cranes". */
  name: MessageKey
  all: MessageKey
  ids(config: ScenarioConfig): string[]
  /** What a machine is called on screen, when that is not its id. */
  label?(id: string, config: ScenarioConfig): string
  query: QueryKind
  type: PageView
  machine: PageView
}

/** In the order a box off a ship meets them, which is the order of the tabs. */
const MACHINE_PAGES: Partial<Record<MachineKind, MachinePages>> = {
  sts: {
    name: 'info.sts.name',
    all: 'info.sts.all',
    ids: (c) => c.sts.map((s) => s.id),
    query: 'quayCranes',
    type: 'QuayCranesPage',
    machine: 'QuayCranePage',
  },
  shc: {
    name: 'info.shc.name',
    all: 'info.shc.all',
    ids: (c) => (c.shcs ?? []).map((s) => s.id),
    query: 'shuttles',
    type: 'ShuttlesPage',
    machine: 'ShuttlePage',
  },
  asc: {
    name: 'info.asc.name',
    all: 'info.asc.all',
    ids: (c) => yardCraneIds(c).map((x) => x.id),
    label: yardCraneNameOf,
    query: 'yardCranes',
    type: 'YardCranesPage',
    machine: 'YardCranePage',
  },
}

/** The machine types this scenario has. */
const machineTypes = (config: ScenarioConfig) => (Object.entries(MACHINE_PAGES) as [MachineKind, MachinePages][]).filter(([, m]) => m.ids(config).length > 0)

const HOME: InfoLinkTo = { to: { page: 'overview' }, label: t('dashboard.title') }
const EQUIPMENT: InfoPage = { page: 'equipment' }

/** The Dashboard's tabs: only pages this scenario has. */
const mainTabs = (config: ScenarioConfig): InfoLinkTo[] => [
  { to: HOME.to, label: t('info.overview.tab') },
  ...(machineTypes(config).length > 0 ? [{ to: EQUIPMENT, label: t('info.all.path') }] : []),
  ...((config.yard?.blocks ?? []).length > 0 ? [{ to: { page: 'yard' }, label: t('info.yard.name') } satisfies InfoLinkTo] : []),
  ...(config.rail ? [{ to: { page: 'trains' }, label: t('info.train.trains') } satisfies InfoLinkTo] : []),
  { to: { page: 'charts' }, label: t('dashboard.tab.charts') },
  { to: { page: 'report' }, label: t('dashboard.tab.report') },
]

const typeTabs = (config: ScenarioConfig): InfoLinkTo[] => [
  { to: EQUIPMENT, label: t('info.all.name') },
  ...machineTypes(config).map(([kind, m]): InfoLinkTo => ({ to: { page: 'type', kind }, label: t(m.name) })),
]

const blockLinks = (config: ScenarioConfig): InfoLinkTo[] => [
  { to: { page: 'yard' }, label: t('info.yard.all') },
  ...(config.yard?.blocks ?? []).map((b): InfoLinkTo => ({ to: { page: 'block', id: b.id }, label: t('info.yard.block', { id: b.id }) })),
]

function yardPageDef(config: ScenarioConfig): InfoPageDef | null {
  if ((config.yard?.blocks ?? []).length === 0) return null
  return { view: 'YardPage', title: t('info.yard.name'), path: [HOME], tabs: mainTabs(config), tab: { page: 'yard' }, machines: blockLinks(config), query: 'yard', entityId: null }
}

function blockPageDef(page: InfoPage & { page: 'block' }, config: ScenarioConfig): InfoPageDef | null {
  const ids = (config.yard?.blocks ?? []).map((b) => b.id)
  if (!ids.includes(page.id)) return null
  return {
    view: 'BlockPage',
    title: t('info.yard.block', { id: page.id }),
    path: [HOME, { to: { page: 'yard' }, label: t('info.yard.name') }],
    tabs: [],
    machines: blockLinks(config),
    query: 'yard',
    entityId: page.id,
  }
}

function trainPageDef(page: InfoPage & { page: 'trains' | 'train' }, config: ScenarioConfig): InfoPageDef | null {
  if (!config.rail) return null
  const all: InfoLinkTo = { to: { page: 'trains' }, label: t('info.train.trains') }
  if (page.page === 'trains') return { view: 'TrainsPage', title: all.label, path: [HOME], tabs: mainTabs(config), tab: page, machines: [], query: 'trainsPage', entityId: null, wide: true }
  const ids = trainIds(config)
  if (!ids.includes(page.id)) return null
  return {
    view: 'TrainPage',
    title: trainName(page.id, config),
    path: [HOME, all],
    tabs: [],
    machines: [{ to: all.to, label: t('info.train.all') }, ...ids.map((id): InfoLinkTo => ({ to: { page: 'train', id }, label: trainName(id, config) }))],
    query: 'trainsPage',
    entityId: page.id,
  }
}

function dashboardPageDef(page: InfoPage & { page: 'overview' | 'charts' | 'report' }, config: ScenarioConfig): InfoPageDef {
  const base = { tabs: mainTabs(config), tab: page, machines: [], entityId: null }
  if (page.page === 'overview') return { ...base, view: 'OverviewPage', title: HOME.label, path: [], query: 'overview' }
  if (page.page === 'charts') return { ...base, view: 'ChartsHost', title: t('dashboard.tab.charts'), path: [HOME], query: 'dashboard', wide: true }
  return { ...base, view: 'ReportPage', title: t('dashboard.tab.report'), path: [HOME], query: null }
}

/** Whether a link has somewhere to go in this scenario. */
export function targetExists(target: InfoTarget, config: ScenarioConfig): boolean {
  if (!isPanel(target)) return infoPageDef(target, config) !== null
  return target.panel === 'gate' ? hasLandside(config) : config.vessels.some((v) => v.id === target.vesselId)
}

/** What the window needs to show a page, or null when there is no such page (yet, or in this scenario). */
export function infoPageDef(page: InfoPage, config: ScenarioConfig): InfoPageDef | null {
  if (page.page === 'yard') return yardPageDef(config)
  if (page.page === 'block') return blockPageDef(page, config)
  if (page.page === 'trains' || page.page === 'train') return trainPageDef(page, config)
  if (page.page === 'overview' || page.page === 'charts' || page.page === 'report') return dashboardPageDef(page, config)
  const above: InfoLinkTo[] = [HOME, { to: EQUIPMENT, label: t('info.all.path') }]
  const types = machineTypes(config)
  if (page.page === 'equipment') return types.length > 0 ? { view: 'EquipmentPage', title: t('info.all.name'), path: [HOME], tabs: mainTabs(config), tab: EQUIPMENT, subTabs: typeTabs(config), machines: [], query: 'equipment', entityId: null } : null
  const entry = types.find(([kind, m]) => (page.page === 'type' ? kind === page.kind : m.ids(config).includes(page.id)))
  if (!entry) return null
  const [kind, m] = entry
  const type: InfoPage = { page: 'type', kind }
  const label = (id: string): string => m.label?.(id, config) ?? id
  const base = {
    query: m.query,
    machines: [{ to: type, label: t(m.all) }, ...m.ids(config).map((id): InfoLinkTo => ({ to: { page: 'machine', id }, label: label(id) }))],
  }
  if (page.page === 'machine') return { ...base, view: m.machine, title: label(page.id), path: [...above, { to: type, label: t(m.name) }], tabs: [], entityId: page.id }
  return { ...base, view: m.type, title: t(m.name), path: above, tabs: mainTabs(config), tab: EQUIPMENT, subTabs: typeTabs(config), entityId: null }
}
