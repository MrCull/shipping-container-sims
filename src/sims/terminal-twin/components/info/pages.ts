/**
 * The registry of info pages: the only place that knows which pages exist. The window takes everything from it (title,
 * path, tabs, machine picker, query, component), so a new page is an entry here and nothing in `InfoWindow.vue`:
 *  - a machine type: an entry in `MACHINE_PAGES`, with its two components, its ids and its worker query;
 *  - any other page: a case in `infoPageDef` (and a value in `modules/infoPages.ts` if there is none yet).
 * Links, tabs and path steps to it appear by themselves.
 */
import type { Component } from 'vue'
import type { ScenarioConfig } from '../../scenario/types'
import type { InfoPage, MachineKind } from '../../modules/infoPages'
import type { QueryKind } from '../../worker/protocol'
import { yardCraneIds } from '../../modules/yardCranes'
import { yardCraneNameOf } from '../../modules/yardCraneText'
import { t, type MessageKey } from '../../i18n/messages'
import BlockPage from './BlockPage.vue'
import EquipmentPage from './EquipmentPage.vue'
import QuayCranePage from './QuayCranePage.vue'
import QuayCranesPage from './QuayCranesPage.vue'
import YardPage from './YardPage.vue'
import YardCranePage from './YardCranePage.vue'
import YardCranesPage from './YardCranesPage.vue'
import ShuttlePage from './ShuttlePage.vue'
import ShuttlesPage from './ShuttlesPage.vue'

export interface InfoLinkTo {
  to: InfoPage
  label: string
}

export interface InfoPageDef {
  /** Gets the query's answer as `data`, and `id` on a machine page. */
  component: Component
  title: string
  /** The pages above it, top first. */
  path: InfoLinkTo[]
  /** The pages beside it (itself included), as tabs. */
  tabs: InfoLinkTo[]
  /** The picker: the page of them all if there is one, then each machine (or block) in order. */
  machines: InfoLinkTo[]
  /** Worker query, asked with the display time as `at`. */
  query: QueryKind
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
  type: Component
  machine: Component
}

/** In the order a box off a ship meets them, which is the order of the tabs. */
const MACHINE_PAGES: Partial<Record<MachineKind, MachinePages>> = {
  sts: {
    name: 'info.sts.name',
    all: 'info.sts.all',
    ids: (c) => c.sts.map((s) => s.id),
    query: 'quayCranes',
    type: QuayCranesPage,
    machine: QuayCranePage,
  },
  shc: {
    name: 'info.shc.name',
    all: 'info.shc.all',
    ids: (c) => (c.shcs ?? []).map((s) => s.id),
    query: 'shuttles',
    type: ShuttlesPage,
    machine: ShuttlePage,
  },
  asc: {
    name: 'info.asc.name',
    all: 'info.asc.all',
    ids: (c) => yardCraneIds(c).map((x) => x.id),
    label: yardCraneNameOf,
    query: 'yardCranes',
    type: YardCranesPage,
    machine: YardCranePage,
  },
}

/** The machine types this scenario has. */
const machineTypes = (config: ScenarioConfig) => (Object.entries(MACHINE_PAGES) as [MachineKind, MachinePages][]).filter(([, m]) => m.ids(config).length > 0)

/** Side by side at the top: all equipment, each machine type, and the yard. */
const mainTabs = (config: ScenarioConfig): InfoLinkTo[] => [
  { to: { page: 'equipment' }, label: t('info.all.name') },
  ...machineTypes(config).map(([kind, m]): InfoLinkTo => ({ to: { page: 'type', kind }, label: t(m.name) })),
  ...((config.yard?.blocks ?? []).length > 0 ? [{ to: { page: 'yard' }, label: t('info.yard.name') } satisfies InfoLinkTo] : []),
]

const blockLinks = (config: ScenarioConfig): InfoLinkTo[] => [
  { to: { page: 'yard' }, label: t('info.yard.all') },
  ...(config.yard?.blocks ?? []).map((b): InfoLinkTo => ({ to: { page: 'block', id: b.id }, label: t('info.yard.block', { id: b.id }) })),
]

function yardPageDef(config: ScenarioConfig): InfoPageDef | null {
  if ((config.yard?.blocks ?? []).length === 0) return null
  return { component: YardPage, title: t('info.yard.name'), path: [], tabs: mainTabs(config), machines: blockLinks(config), query: 'yard', entityId: null }
}

function blockPageDef(page: InfoPage & { page: 'block' }, config: ScenarioConfig): InfoPageDef | null {
  const ids = (config.yard?.blocks ?? []).map((b) => b.id)
  if (!ids.includes(page.id)) return null
  return {
    component: BlockPage,
    title: t('info.yard.block', { id: page.id }),
    path: [{ to: { page: 'yard' }, label: t('info.yard.name') }],
    tabs: [],
    machines: blockLinks(config),
    query: 'yard',
    entityId: page.id,
  }
}

/** What the window needs to show a page, or null when there is no such page (yet, or in this scenario). */
export function infoPageDef(page: InfoPage, config: ScenarioConfig): InfoPageDef | null {
  if (page.page === 'yard') return yardPageDef(config)
  if (page.page === 'block') return blockPageDef(page, config)
  const above: InfoLinkTo = { to: { page: 'equipment' }, label: t('info.all.path') }
  const types = machineTypes(config)
  if (page.page === 'equipment') return types.length > 0 ? { component: EquipmentPage, title: t('info.all.name'), path: [], tabs: mainTabs(config), machines: [], query: 'equipment', entityId: null } : null
  const entry = types.find(([kind, m]) => (page.page === 'type' ? kind === page.kind : m.ids(config).includes(page.id)))
  if (!entry) return null
  const [kind, m] = entry
  const type: InfoPage = { page: 'type', kind }
  const label = (id: string): string => m.label?.(id, config) ?? id
  const base = {
    query: m.query,
    machines: [{ to: type, label: t(m.all) }, ...m.ids(config).map((id): InfoLinkTo => ({ to: { page: 'machine', id }, label: label(id) }))],
  }
  if (page.page === 'machine') return { ...base, component: m.machine, title: label(page.id), path: [above, { to: type, label: t(m.name) }], tabs: [], entityId: page.id }
  return { ...base, component: m.type, title: t(m.name), path: [above], tabs: mainTabs(config), entityId: null }
}
