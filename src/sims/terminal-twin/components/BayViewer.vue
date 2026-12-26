<script setup lang="ts">
/**
 * Bay viewer popup (spec #106, #115): one bay of a vessel at a time as hold and deck cross-sections (row x tier),
 * picked on the ship's side view (`ShipStrip.vue`), a hover tooltip with the box's properties and a side list of the
 * bay's work packages. All the grouping and status logic is the pure view-model in `modules/bayView.ts`; this only
 * draws it. Two cards, Discharge plan and Load plan (#162), show each plan's progress and pick the one drawn (the store
 * keeps the choice for the run). Refreshes once a second while open (never per frame).
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import CranePlanView from './CranePlanView.vue'
import ShipStrip from './ShipStrip.vue'
import TtIcon from './ui/TtIcon.vue'
import { useFloatingPanel } from '../composables/useFloatingPanel'
import { BAY_PLANS, BAY_VIEW_MODES, buildBayView, remainingByPlan, vesselProgress, type BayCell, type BayView, type CellStatus } from '../modules/bayView'
import { craneColour } from '../modules/cranePlanView'
import { useTwinStore } from '../store/twinStore'
import { t, type MessageKey } from '../i18n/messages'
import { colourKeyLabel } from '../modules/colourLabels'
import { COLOUR_BY_MODES, type ColourBy } from '../modules/colourBy'

const store = useTwinStore()

const REFRESH_MS = 1000

let timer: ReturnType<typeof setInterval> | null = null

/** The panel floats: drag the header, resize from the corner, remembered for the session (#288). */
const viewerEl = ref<HTMLElement | null>(null)
const float = useFloatingPanel(viewerEl, 'tt.bayViewer.panel')

const vesselName = computed(() => store.config?.vessels.find((v) => v.id === store.bayViewerVesselId)?.name ?? store.bayViewerVesselId ?? '')

/** Each plan over the whole vessel (#427): moves done of total, the overall figure in the tooltip. */
const plans = computed(() => {
  const data = store.bayViewData
  if (!data) return []
  const left = remainingByPlan(data)
  return BAY_PLANS.map((id) => {
    const p = vesselProgress(data, id)
    return { id, ...p, left: left[id], title: t('bayViewer.vesselProgressOverall', { done: p.overall.done, total: p.overall.total }) }
  })
})
const pct = (done: number, total: number): string => (total > 0 ? `${Math.round((100 * done) / total)}%` : '0%')

const view = computed<BayView | null>(() => {
  const data = store.bayViewData
  if (!data) return null
  const locate = (id: string): string => store.locations.vesselSlot(id)?.notation ?? id
  try {
    return buildBayView(data, store.bayViewerBay, { colourMode: store.colourBy, locate, robDisplay: store.robDisplay, plan: store.bayPlan })
  } catch {
    return null
  }
})

const pad2 = (n: number): string => String(n).padStart(2, '0')
const hasContinuation = computed(() => view.value?.panels[1].sections.some((sec) => sec.tiers.some((row) => row.cells.some((c) => c.continuation))) ?? false)

/** The crane of the bay's packages, named once over the list when it is the same for all of them. */
const bayCrane = computed(() => {
  const ids = new Set(view.value?.packages.map((p) => p.stsId))
  return ids.size === 1 ? [...ids][0] : null
})

/** Follow a crane: the bay on show is the one it works, as it moves along the ship, until another bay or vessel is picked. */
const followed = ref<string | null>(null)
const followable = computed(() => followed.value ?? bayCrane.value)
const bayOf = (sts: string): number | undefined => view.value?.strip.find((e) => e.cranes.includes(sts))?.bay
watch([followed, () => (followed.value === null ? undefined : bayOf(followed.value))], ([sts, bay]) => {
  if (sts !== null && bay !== undefined) store.setBayViewerBay(bay)
})
watch(
  () => store.bayViewerBay,
  (bay) => {
    const at = followed.value === null ? undefined : bayOf(followed.value)
    if (at !== undefined && at !== bay) followed.value = null
  },
)
watch(
  () => store.bayViewerVesselId,
  () => (followed.value = null),
)

function tierText([from, to]: [number, number]): string {
  return from === to ? t('bayViewer.pkgTier', { tier: pad2(from) }) : t('bayViewer.pkgTiers', { from: pad2(from), to: pad2(to) })
}

/** Row numbers of a wide ship do not fit over small cells: every third one stays, counted from the centreline (CSS shows the rest when there is room). */
const spareRowNo = (i: number, rows: number): boolean => rows > 14 && (i - Math.floor(rows / 2)) % 3 !== 0

/** Tiers of the bay, deck and hold: a resized panel shares its height between them. */
const tierCount = computed(() => view.value?.sections.reduce((n, s) => n + s.tiers.length, 0) ?? 0)

/** The package row under the pointer (#431): its cells are outlined, so a bay section's several load bands show apart. */
const focusPackage = ref<string | null>(null)
const focusCells = computed(() => new Set(view.value?.packages.find((p) => p.id === focusPackage.value)?.slotIds ?? []))

function cellClass(c: BayCell): string[] {
  const out = [`st-${c.status}`]
  if (c.colour !== null) out.push('coloured')
  if (focusCells.value.has(c.slotId)) out.push('in-package')
  return out
}

/** The property modes fill a cell with the colour the 3D view uses for that value (the state shows in marks over it). */
const cellStyle = (c: BayCell): { backgroundColor: string } | undefined => (c.colour === null ? undefined : { backgroundColor: c.colour })

/** `default` shows the state of each cell; every other mode is the Colour by menu's. */
const stateMode = computed(() => store.colourBy === 'default')

/** A done cell reads "Loaded" in the load plan and "Discharged" in the discharge plan. */
const statusText = (s: CellStatus): string => t((s === 'done' ? `bayViewer.status.done.${store.bayPlan}` : `bayViewer.status.${s}`) as MessageKey)

function legendText(key: string): string {
  return stateMode.value ? statusText(key as CellStatus) : colourKeyLabel(store.colourBy, key)
}

/** Hover: the cell under the pointer and where to draw its tooltip (client coordinates). */
const hovered = ref<{ cell: BayCell; x: number; y: number } | null>(null)
function hover(cell: BayCell, e: MouseEvent): void {
  hovered.value = { cell, x: e.clientX, y: e.clientY }
}

const tipRows = computed(() => {
  const h = hovered.value
  if (!h) return []
  const d = h.cell.details
  const rows: { label: string; value: string }[] = [
    { label: t('bayViewer.tip.location'), value: d.location },
    { label: t('bayViewer.tip.status'), value: statusText(d.status) },
  ]
  if (d.boxId) rows.push({ label: t('bayViewer.tip.container'), value: d.boxId })
  if (d.size) rows.push({ label: t('inspector.fact.size'), value: d.size })
  if (d.isoType) rows.push({ label: t('inspector.fact.isoType'), value: d.isoType })
  if (d.line) rows.push({ label: t('inspector.fact.line'), value: d.line })
  if (d.direction) rows.push({ label: t('inspector.fact.direction'), value: t(`inspector.direction.${d.direction}` as MessageKey) })
  if (d.pol) rows.push({ label: t('inspector.fact.pol'), value: d.pol })
  if (d.pod) rows.push({ label: t('inspector.fact.pod'), value: d.pod })
  if (d.grossKg !== undefined) rows.push({ label: t('inspector.fact.grossWeight'), value: t('inspector.kg', { n: store.fmt.number(d.grossKg, 0) }) })
  if (d.weightClass) rows.push({ label: t('inspector.fact.weightClass'), value: t(`inspector.weightClass.${d.weightClass}` as MessageKey) })
  if (d.full !== undefined) rows.push({ label: t('inspector.fact.load'), value: t(`inspector.load.${d.full ? 'full' : 'empty'}` as MessageKey) })
  if (d.emptyFor) rows.push({ label: t('bayViewer.tip.emptyFor'), value: [d.emptyFor.isoType ?? d.emptyFor.size, d.emptyFor.line].join(' · ') })
  return rows
})

const tipStyle = computed(() => {
  const h = hovered.value
  if (!h) return {}
  const x = Math.min(h.x + 14, window.innerWidth - 250)
  const y = Math.min(h.y + 14, window.innerHeight - 260)
  return { left: `${x}px`, top: `${y}px` }
})

onMounted(() => {
  timer = setInterval(() => {
    if (store.bayViewerVesselId && !store.busy) void store.refreshBayView()
  }, REFRESH_MS)
})
onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
})
</script>

<template>
  <section
    ref="viewerEl"
    class="bay-viewer"
    :class="{ sized: float.resized.value }"
    :style="float.style.value"
    data-testid="tt-bay-viewer"
    role="dialog"
    :aria-label="t('bayViewer.title')"
    @mouseleave="hovered = null"
  >
    <header
      class="head"
      data-testid="tt-bay-head"
      :title="t('panel.move')"
      v-on="float.handle"
    >
      <TtIcon
        class="grip"
        name="grip"
      />
      <h2 data-testid="tt-bay-heading">
        {{ view ? vesselName : t('bayViewer.title') }}
        <span
          v-if="view && store.bayViewMode === 'bays'"
          class="head-bay"
        >{{ t('bayViewer.panelBay', { bay: pad2(view.bayNumber) }) }}</span>
      </h2>
      <div
        v-if="view"
        class="modes"
        role="radiogroup"
        data-testid="tt-bay-mode"
        :data-mode="store.bayViewMode"
        :aria-label="t('bayViewer.mode')"
      >
        <button
          v-for="m in BAY_VIEW_MODES"
          :key="m"
          type="button"
          role="radio"
          class="mode"
          :class="{ active: store.bayViewMode === m }"
          :aria-checked="store.bayViewMode === m"
          :data-testid="`tt-bay-mode-${m}`"
          @click="store.setBayViewMode(m)"
        >
          {{ t(`bayViewer.mode.${m}` as MessageKey) }}
        </button>
      </div>
      <button
        type="button"
        class="icon-btn"
        data-testid="tt-bay-close"
        :title="t('bayViewer.close')"
        :aria-label="t('bayViewer.close')"
        @click="store.closeBayViewer()"
      >
        <TtIcon name="close" />
      </button>
    </header>

    <p
      v-if="!view"
      class="muted waiting"
    >
      {{ t('bayViewer.noVessel') }}
    </p>

    <CranePlanView v-else-if="store.bayViewMode === 'crane-plan'" />

    <div
      v-else
      class="content"
    >
      <div
        class="plans"
        role="radiogroup"
        data-testid="tt-bay-plan"
        :data-plan="store.bayPlan"
        :aria-label="t('bayViewer.plan')"
      >
        <button
          v-for="p in plans"
          :key="p.id"
          type="button"
          role="radio"
          class="plan-card"
          :class="[`plan-${p.id}`, { active: store.bayPlan === p.id }]"
          :aria-checked="store.bayPlan === p.id"
          :title="p.title"
          :data-testid="`tt-bay-plan-${p.id}`"
          :data-done="p.done"
          :data-total="p.total"
          @click="store.setBayPlan(p.id)"
        >
          <span class="plan-name">{{ t(`bayViewer.plan.${p.id}` as MessageKey) }}</span>
          <span class="plan-left"><strong :data-testid="`tt-bay-plan-count-${p.id}`">{{ p.left }}</strong> {{ t('bayViewer.toGo') }}</span>
          <span class="plan-done">{{ t('bayViewer.stripProgress', { done: p.done, total: p.total }) }}</span>
          <span
            class="plan-bar"
            :style="{ '--done': pct(p.done, p.total) }"
          />
        </button>
      </div>

      <ShipStrip
        :strip="view.strip"
        :bay="view.bay"
        :prev="view.prev"
        :next="view.next"
        :plan="store.bayPlan"
        @go="store.setBayViewerBay($event)"
      />

      <div class="body">
        <div class="plan">
          <p
            v-if="view.rob"
            class="rob-note"
            data-testid="tt-bay-rob-note"
          >
            {{ t('bayViewer.robBay') }}
          </p>
          <div
            class="panels"
            :style="{ '--tiers': tierCount }"
          >
            <div
              v-for="panel in view.panels"
              :key="panel.half"
              class="panel"
              :data-testid="`tt-bay-panel-${panel.half}`"
              :data-bay-number="panel.bayNumber"
            >
              <h3
                class="panel-title"
                data-testid="tt-bay-panel-title"
              >
                {{ t('bayViewer.panelBay', { bay: pad2(panel.bayNumber) }) }}
                <span>{{ t(`bayViewer.panel.${panel.half}` as MessageKey) }}</span>
              </h3>
              <template
                v-for="(section, si) in panel.sections"
                :key="section.deck ? 'deck' : 'hold'"
              >
                <div
                  class="section"
                  :class="section.deck ? 'on-deck' : 'in-hold'"
                  :data-testid="section.deck ? 'tt-bay-deck' : 'tt-bay-hold'"
                  :style="{ '--cols': section.rowNumbers.length }"
                  :aria-label="section.deck ? t('bayViewer.deck') : t('bayViewer.hold')"
                  role="group"
                >
                  <div
                    v-if="si === 0"
                    class="axis"
                    :aria-label="t('bayViewer.rowsAxis')"
                  >
                    <span class="tier-no" />
                    <span
                      v-for="(n, i) in section.rowNumbers"
                      :key="i"
                      class="row-no"
                      :class="{ spare: spareRowNo(i, section.rowNumbers.length) }"
                    >{{ pad2(n) }}</span>
                  </div>
                  <div
                    v-for="tier in section.tiers"
                    :key="tier.tier"
                    class="tier"
                  >
                    <span class="tier-no">{{ pad2(tier.number) }}</span>
                    <div
                      v-for="(c, ci) in tier.cells"
                      :key="ci"
                      class="pos"
                    >
                      <span
                        v-if="c.absent"
                        class="cell absent"
                        data-testid="tt-bay-absent"
                        aria-hidden="true"
                      />
                      <span
                        v-else
                        class="cell"
                        :class="cellClass(c)"
                        :style="cellStyle(c)"
                        data-testid="tt-bay-cell"
                        :data-slot="c.slotId"
                        :data-status="c.status"
                        :data-key="c.colourKey ?? ''"
                        :data-continuation="c.continuation ? 'true' : undefined"
                        :data-rob="c.rob ? 'true' : undefined"
                        @mouseenter="hover(c, $event)"
                        @mousemove="hover(c, $event)"
                      />
                    </div>
                  </div>
                </div>
                <div
                  v-if="si === 0"
                  class="hatch-line"
                  aria-hidden="true"
                />
              </template>
            </div>
          </div>

          <ul
            class="legend"
            data-testid="tt-bay-legend"
            :aria-label="t('bayViewer.legend')"
          >
            <li
              v-for="l in view.legend"
              :key="l.key"
            >
              <span
                class="cell swatch"
                :class="[l.index === null ? `st-${l.key}` : 'coloured']"
                :style="l.hex ? { backgroundColor: l.hex } : undefined"
              />
              {{ legendText(l.key) }}
              <span
                v-if="stateMode"
                class="count"
              >{{ view.counts[l.key as CellStatus] }}</span>
            </li>
            <li v-if="hasContinuation">
              <span
                class="cell swatch"
                :class="`st-planned-${store.bayPlan}`"
                data-continuation="true"
              />
              {{ t('bayViewer.legendContinuation') }}
            </li>
          </ul>
          <label
            class="colour-by"
            :title="t('bayViewer.colourFromMenu')"
          >
            {{ t('bayViewer.colourBy') }}
            <select
              data-testid="tt-bay-colour-mode"
              :value="store.colourBy"
              @change="store.setColourBy(($event.target as HTMLSelectElement).value as ColourBy)"
            >
              <option
                v-for="m in COLOUR_BY_MODES"
                :key="m"
                :value="m"
              >
                {{ m === 'default' ? t('bayViewer.mode.status') : t(`colourBy.mode.${m}` as MessageKey) }}
              </option>
            </select>
          </label>
        </div>

        <aside class="side">
          <h3>
            {{ t('bayViewer.packages') }}
            <button
              v-if="followable"
              type="button"
              class="crane"
              :class="`tt-crane-${craneColour(followable)}`"
              data-testid="tt-bay-follow"
              :aria-pressed="followed !== null"
              :title="t('bayViewer.followTip', { sts: followable })"
              @click="followed = followed === null ? followable : null"
            >
              {{ t(followed === null ? 'bayViewer.follow' : 'bayViewer.following', { sts: followable }) }}
            </button>
          </h3>
          <p
            v-if="view.packages.length === 0"
            class="muted"
          >
            {{ t('bayViewer.noPackages') }}
          </p>
          <ul
            v-else
            class="packages"
            data-testid="tt-bay-packages"
          >
            <li
              v-for="p in view.packages"
              :key="p.id"
              class="pkg"
              :data-package="p.id"
              :data-status="p.status"
              @pointerenter="focusPackage = p.id"
              @pointerleave="focusPackage = null"
            >
              <TtIcon
                v-if="p.status === 'complete'"
                class="pkg-mark"
                name="check"
              />
              <span
                v-else
                class="pkg-mark dot"
              />
              <span class="pkg-kind">{{ t('bayViewer.pkgLine', { kind: t(`bayViewer.pkg.${p.kind}` as MessageKey), section: p.section === 'deck' ? t('bayViewer.deck') : t('bayViewer.hold') }) }}</span>
              <span
                v-if="p.total !== null"
                class="pkg-count"
              >{{ t('bayViewer.progress', { done: p.done ?? 0, total: p.total }) }}</span>
              <span class="pkg-meta">{{ [t(`bayViewer.pkgState.${p.status}` as MessageKey), ...(p.tiers ? [tierText(p.tiers)] : []), ...(bayCrane ? [] : [p.stsId])].join(' · ') }}</span>
              <span
                v-if="p.total && p.status === 'active'"
                class="pkg-bar"
                :style="{ '--done': pct(p.done ?? 0, p.total) }"
              />
            </li>
          </ul>
        </aside>
      </div>
    </div>

    <span
      class="resize-handle"
      data-testid="tt-bay-resize"
      :title="t('bayViewer.resize')"
      @pointerdown="float.startResize"
      @pointermove="float.moveResize"
      @pointerup="float.endResize"
      @pointercancel="float.endResize"
    />

    <div
      v-if="hovered"
      class="tip"
      data-testid="tt-bay-tooltip"
      :style="tipStyle"
    >
      <dl>
        <template
          v-for="r in tipRows"
          :key="r.label"
        >
          <dt>{{ r.label }}</dt>
          <dd>{{ r.value }}</dd>
        </template>
      </dl>
    </div>
  </section>
</template>

<style scoped>
.bay-viewer {
  --bv-planned-discharge: var(--tt-data-discharge);
  --bv-planned-load: var(--tt-data-load);
  --bv-in-progress: var(--tt-data-active);
  --bv-done: var(--tt-data-done);
  --bv-rob: var(--tt-data-rob);
  position: absolute;
  top: 3.6rem;
  left: 0.9rem;
  z-index: 8;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  width: min(58rem, calc(100% - 1.8rem));
  max-width: calc(100% - 0.4rem);
  max-height: calc(100% - 12rem); /* clear of the overlay bar at the bottom, also after a small drag */
  overflow: hidden;
  border-radius: var(--tt-radius-lg);
  border: 1px solid var(--tt-border);
  background: var(--tt-panel-strong);
  color: var(--tt-text);
  font-size: var(--tt-text-sm);
  box-shadow: var(--tt-shadow);
  pointer-events: auto;
}

.head {
  flex: none;
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.85rem 1rem 0.75rem 1.15rem;
  cursor: grab;
  touch-action: none;
  user-select: none;
}

.head:active {
  cursor: grabbing;
}

.grip {
  margin: 0 -0.45rem 0 -0.4rem;
  color: var(--tt-text-faint);
  font-size: 1.15rem;
  stroke-width: 3;
}

.head:hover .grip {
  color: var(--tt-text);
}

h2 {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: 1.45rem;
  font-weight: 750;
  letter-spacing: -0.03em;
  line-height: 1.2;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.head-bay {
  margin-left: 0.35rem;
  color: var(--tt-text-muted);
  font-weight: 500;
}

.modes {
  flex: none;
  display: flex;
  gap: 2px;
  padding: 3px;
  background: var(--tt-control);
  border-radius: var(--tt-radius);
}

.mode {
  padding: 0.35rem 0.8rem;
  background: none;
  border: none;
  border-radius: var(--tt-radius-sm);
  color: var(--tt-text-muted);
  font: inherit;
  font-weight: 600;
}

.mode:hover {
  color: var(--tt-text);
}

.mode.active {
  background: var(--tt-accent);
  color: var(--tt-on-accent);
}

.icon-btn {
  flex: none;
  display: grid;
  place-items: center;
  width: 2.1rem;
  height: 2.1rem;
  background: none;
  border: none;
  border-radius: var(--tt-radius-sm);
  color: var(--tt-text-muted);
  font-size: 1rem;
}

.icon-btn:hover {
  background: var(--tt-control-hover);
  color: var(--tt-text);
}

.muted {
  color: var(--tt-text-muted);
}

.waiting {
  padding: 0 1.15rem 1.15rem;
}

.content {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 0.9rem;
  min-height: 0;
  padding: 0.15rem 1.15rem 1.15rem;
  overflow: auto;
  scrollbar-width: thin;
  container: bay-content / inline-size;
}

.content > * {
  flex: none;
}

.plans {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.6rem;
}

.plan-card {
  display: grid;
  grid-template-columns: 1fr auto;
  align-items: baseline;
  gap: 0.05rem 0.75rem;
  padding: 0.55rem 0.8rem 0.65rem;
  background: var(--tt-surface-raised);
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius);
  color: var(--tt-text);
  font: inherit;
  text-align: left;
}

.plan-card:hover {
  border-color: var(--tt-border-strong);
}

.plan-card.active {
  border-color: var(--tt-accent);
  box-shadow: inset 0 0 0 1px var(--tt-accent);
}

.plan-name {
  font-size: 0.95rem;
  font-weight: 650;
}

.plan-left {
  grid-row: span 2;
  align-self: center;
  color: var(--tt-text-muted);
}

.plan-left strong {
  color: var(--tt-text);
  font-size: 1.6rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.03em;
  line-height: 1.1;
}

.plan-done {
  color: var(--tt-text-muted);
  font-variant-numeric: tabular-nums;
}

.plan-bar {
  --fill: var(--bv-planned-discharge);
  grid-column: 1 / -1;
  height: 5px;
  margin-top: 0.4rem;
  border-radius: 3px;
  background: linear-gradient(to right, var(--fill) var(--done), var(--tt-border) var(--done));
}

.plan-load .plan-bar {
  --fill: var(--bv-planned-load);
}

.body {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 15.5rem;
  gap: 1.4rem;
  align-items: start;
}

.plan {
  min-width: 0;
  container-type: inline-size;
}

.rob-note {
  margin-bottom: 0.6rem;
  color: var(--tt-text-muted);
}

.panels {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1rem;
}

.panel {
  --gutter: 1.5rem;
  min-width: 0;
}

h3 {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: var(--tt-text-md);
  font-weight: 650;
}

.panel-title {
  margin: 0 0 0.35rem var(--gutter);
}

.panel-title span {
  color: var(--tt-text-muted);
  font-size: var(--tt-text-sm);
  font-weight: 400;
}

.section {
  /* as large as the two cross-sections side by side allow, up to `--cell-max` */
  --cell: clamp(7px, calc((50cqw - 0.5rem - var(--gutter) - 14px) / var(--cols) - 2px), var(--cell-max, 26px));
  position: relative;
  width: max-content;
  padding: 4px 6px;
}

/* The hull around the hold; the deck boxes stand on it. */
.in-hold::before {
  content: '';
  position: absolute;
  inset: 0 0 0 var(--gutter);
  background: var(--tt-surface-raised);
  border: 1px solid var(--tt-border);
  border-top: none;
  border-radius: 0 0 1.6rem 1.6rem;
}

.axis,
.tier {
  position: relative;
  display: grid;
  grid-template-columns: var(--gutter) repeat(var(--cols), var(--cell));
  gap: 2px;
  margin-bottom: 2px;
}

.tier-no,
.row-no {
  color: var(--tt-text-muted);
  font-size: clamp(0.65rem, calc(var(--cell) * 0.34), 0.875rem);
  font-variant-numeric: tabular-nums;
  text-align: center;
}

.tier-no {
  margin-left: -6px;
  line-height: var(--cell);
}

.row-no {
  display: flex;
  justify-content: center;
  min-width: 0;
  line-height: 1.2;
}

.row-no.spare {
  visibility: hidden;
}

@container (min-width: 900px) {
  .row-no.spare {
    visibility: visible;
  }
}

.hatch-line {
  height: 5px;
  margin: 1px 0 0 var(--gutter);
  border-radius: 2px;
  background: var(--tt-border-strong);
}

.pos {
  display: flex;
  height: var(--cell);
}

.cell {
  position: relative;
  flex: 1;
  box-sizing: border-box;
  min-width: 0;
  border-radius: 3px;
  border: 1px solid transparent;
}

.cell.st-empty {
  border-color: var(--tt-border);
}

/* Outside the hull profile: no cell, so the hold reads as a V (the grid keeps the rows aligned). */
.cell.absent {
  visibility: hidden;
}

/* Fill: by state, or inline by the colour mode (the same colours as the 3D view). */
.cell.st-planned-discharge {
  background: var(--bv-planned-discharge);
}
.cell.st-planned-load {
  background: var(--bv-planned-load);
}
.cell.st-in-progress {
  background: var(--bv-in-progress);
}
.cell.st-done {
  background: var(--bv-done);
}
.cell.st-rob {
  background: var(--bv-rob);
}

/* State marks that survive any fill: ring = in progress, faded with a tick = done, stripes = ROB, dashed = still to load. */
.cell.st-planned-load.coloured {
  border: 1px dashed var(--tt-text);
}
.cell.st-in-progress {
  box-shadow: 0 0 0 2px var(--tt-panel-strong), 0 0 0 4px var(--bv-in-progress);
  z-index: 1;
  animation: bv-pulse 0.9s ease-in-out infinite alternate;
}
.cell.st-done {
  opacity: 0.35;
}
.cell.st-rob {
  background-image: repeating-linear-gradient(45deg, var(--tt-hatch) 0 2px, transparent 2px 5px);
}
.cell.st-rob:not(.coloured) {
  opacity: 0.4;
}
.cell[data-continuation='true'] {
  opacity: 0.45;
}
.cell[data-continuation='true'].st-done,
.cell[data-continuation='true'].st-rob {
  opacity: 0.22;
}
/* The cells of the package row under the pointer (#431). */
.cell.in-package {
  opacity: 1;
  outline: 2px solid var(--tt-text);
  outline-offset: 0;
  z-index: 2;
}
.cell.st-done:not([data-continuation])::after {
  content: '';
  position: absolute;
  left: 34%;
  top: 14%;
  width: 24%;
  height: 48%;
  border: solid var(--tt-text);
  border-width: 0 2px 2px 0;
  transform: rotate(40deg);
}

@keyframes bv-pulse {
  to {
    box-shadow: 0 0 0 2px var(--tt-panel-strong), 0 0 0 4px transparent;
  }
}

@media (prefers-reduced-motion: reduce) {
  .cell.st-in-progress {
    animation: none;
  }
}

.legend {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem 1.1rem;
  margin: 0.9rem 0 0;
  padding: 0;
  color: var(--tt-text-muted);
  list-style: none;
}

.legend li {
  display: flex;
  align-items: center;
  gap: 0.4rem;
}

.swatch {
  flex: none;
  width: 14px;
  height: 14px;
}

.swatch.st-in-progress {
  animation: none;
  box-shadow: none;
}

.legend .count {
  color: var(--tt-text);
  font-weight: 650;
  font-variant-numeric: tabular-nums;
}

.colour-by {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  margin-top: 0.7rem;
  color: var(--tt-text-muted);
}

.colour-by select {
  padding: 0.25rem 0.5rem;
  background: var(--tt-surface-raised);
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius-sm);
  color: var(--tt-text);
  font: inherit;
}

.crane {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  margin-left: auto;
  padding: 0.2rem 0.55rem;
  white-space: nowrap;
  background: none;
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius-sm);
  color: var(--tt-text);
  font: inherit;
  font-size: var(--tt-text-xs);
}

.crane:hover {
  border-color: var(--tt-border-strong);
}

.crane[aria-pressed='true'] {
  background: var(--tt-accent-soft);
  border-color: var(--tt-accent);
}

.crane::before {
  content: '';
  width: 0.6rem;
  height: 0.6rem;
  background: var(--tt-crane);
  border-radius: 2px;
}

.packages {
  margin: 0.35rem 0 0;
  padding: 0;
  list-style: none;
}

.pkg {
  position: relative;
  display: grid;
  grid-template-columns: 1.1rem 1fr auto;
  align-items: baseline;
  column-gap: 0.45rem;
  padding: 0.4rem 0.5rem;
  border-radius: var(--tt-radius-sm);
}

.pkg:hover {
  background: var(--tt-control);
}

.pkg[data-status='active'] {
  background: var(--tt-surface-raised);
  box-shadow: inset 0 0 0 1px var(--bv-in-progress);
}

.pkg-mark {
  align-self: center;
  justify-self: center;
  color: var(--tt-success);
  stroke-width: 2.6;
}

.dot {
  box-sizing: border-box;
  width: 0.65rem;
  height: 0.65rem;
  border: 2px solid var(--tt-border-strong);
  border-radius: 50%;
}

.pkg[data-status='released'] .dot {
  border-color: var(--tt-accent);
}

.pkg[data-status='active'] .dot {
  background: var(--bv-in-progress);
  border-color: var(--bv-in-progress);
}

.pkg-kind {
  font-weight: 600;
}

.pkg[data-status='complete'] .pkg-kind {
  color: var(--tt-text-muted);
  font-weight: 500;
}

.pkg-count {
  font-variant-numeric: tabular-nums;
}

.pkg-meta {
  grid-column: 2 / -1;
  color: var(--tt-text-muted);
  font-size: var(--tt-text-xs);
}

.pkg-bar {
  grid-column: 2 / -1;
  height: 4px;
  margin: 0.35rem 0 0.15rem;
  border-radius: 2px;
  background: linear-gradient(to right, var(--bv-in-progress) var(--done), var(--tt-border) var(--done));
}

.tip {
  position: fixed;
  z-index: 20;
  min-width: 11rem;
  max-width: 16rem;
  padding: 0.55rem 0.7rem;
  border-radius: var(--tt-radius);
  border: 1px solid var(--tt-border-strong);
  background: var(--tt-surface-raised);
  box-shadow: var(--tt-shadow);
  pointer-events: none;
}

.tip dl {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 0.15rem 0.75rem;
  margin: 0;
}

.tip dt {
  color: var(--tt-text-muted);
}

.tip dd {
  margin: 0;
  font-variant-numeric: tabular-nums;
  word-break: break-word;
}

.resize-handle {
  position: absolute;
  right: 3px;
  bottom: 3px;
  z-index: 6;
  width: 18px;
  height: 18px;
  cursor: nwse-resize;
  touch-action: none;
  background: linear-gradient(135deg, transparent 0 55%, var(--tt-text-muted) 55% 62%, transparent 62% 72%, var(--tt-text-muted) 72% 79%, transparent 79%);
  clip-path: circle(12px at 6px 6px);
}

/*
 * Resized by the user: the cross-sections fill the panel, in width and height. The panels box takes the height left over
 * and is a size container, so a cell can be cut from both; `--fixed` is what stands over and between the tiers. Below its
 * least height the content scrolls. In one column (below) they fill the width alone.
 */
.sized .section {
  --cell-max: 60px;
}

@container bay-content (min-width: 761px) {
  .sized .body {
    flex: 1 0 auto;
    align-items: stretch;
  }

  .sized .plan {
    display: flex;
    flex-direction: column;
  }

  .sized .panels {
    --fixed: 4.8rem;
    flex: 1;
    grid-template-columns: max-content max-content;
    justify-content: space-evenly;
    min-height: calc(var(--fixed) + var(--tiers) * 18px);
    container-type: size;
  }

  .sized .section {
    --cell-max: max(16px, calc((100cqh - var(--fixed)) / var(--tiers) - 2px));
  }
}

/* Too narrow for two cross-sections side by side: the aft half goes under the fore half. */
@container (max-width: 480px) {
  .panels {
    grid-template-columns: 1fr;
    justify-items: start;
  }

  .section {
    --cell: clamp(7px, calc((100cqw - var(--gutter) - 14px) / var(--cols) - 2px), var(--cell-max, 28px));
  }
}

/* A narrow panel (a phone, or resized small): one column, the work packages under the bay. */
@container (max-width: 760px) {
  .plan-card {
    grid-template-columns: 1fr;
  }

  .body {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 560px) {
  .head {
    flex-wrap: wrap;
  }

  h2 {
    font-size: 1.15rem;
  }

  .modes {
    order: 3;
    width: 100%;
  }

  .mode {
    flex: 1;
  }
}
</style>
