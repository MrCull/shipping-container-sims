<script setup lang="ts">
/**
 * One bay as hold and deck cross-sections (row x tier), a fore and an aft panel, with the key and the Colour by list.
 * Draws the view-model of `modules/bayView.ts`; the cell colours are the same as the 3D view's, except by weight (#512):
 * then `weight` shades each cell by its box's tonnes, with the number in it and the total under each stack.
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { BayCell, BayView, CellStatus } from '../../modules/bayView'
import { colourKeyLabel } from '../../modules/colourLabels'
import { COLOUR_BY_MODES, type ColourBy } from '../../modules/colourBy'
import { HEAVY_ON_LIGHT_KG, shadeOf, SHADE_RANGE_T, type BayWeight } from '../../modules/bayWeight'
import { statusText } from '../../modules/bayText'
import { useTwinStore } from '../../store/twinStore'
import { t, type MessageKey } from '../../i18n/messages'

/** `focusPackage`: the work package whose cells are outlined. */
const props = defineProps<{ view: BayView; focusPackage: string | null; weight: BayWeight | null }>()
const emit = defineEmits<{ hover: [at: { cell: BayCell; x: number; y: number; onKg?: number }] }>()
const store = useTwinStore()

const pad2 = (n: number): string => String(n).padStart(2, '0')
const hasContinuation = computed(() => props.view.panels[1].sections.some((sec) => sec.tiers.some((row) => row.cells.some((c) => c.continuation))))

/** Row numbers of a wide ship do not fit over small cells: every third one stays, counted from the centreline (CSS shows the rest when there is room). */
const spareRowNo = (i: number, rows: number): boolean => rows > 14 && (i - Math.floor(rows / 2)) % 3 !== 0

/** Tiers of the bay, deck and hold: a resized panel shares its height between them. */
const tierCount = computed(() => props.view.sections.reduce((n, s) => n + s.tiers.length, 0))

const focusCells = computed(() => new Set(props.view.packages.find((p) => p.id === props.focusPackage)?.slotIds ?? []))

function cellClass(c: BayCell): string[] {
  const out = [`st-${c.status}`]
  if (c.colour !== null) out.push('coloured')
  if (focusCells.value.has(c.slotId)) out.push('in-package')
  const kg = kgOf(c)
  if (kg > 0) out.push('weighed', shadeOf(kg) > 0.55 ? 'dark' : 'light')
  if (props.weight?.marked.has(c.slotId)) out.push('heavy')
  return out
}

/** Weight of the box in a cell when the view is by weight, else 0 (also for a box without a known weight). */
const kgOf = (c: BayCell): number => (c.status === 'empty' ? 0 : (props.weight?.slotKg.get(c.slotId) ?? 0))
const tonnes = (kg: number): string => store.fmt.massNumber(kg / 1000)
const heavyBy = computed(() => store.fmt.mass(HEAVY_ON_LIGHT_KG / 1000, 0))

/** The heaviest stack of the bay fills its space under the drawing; the others are drawn to the same scale. */
const heaviest = computed(() => Math.max(1, ...(props.weight?.stacksKg ?? [])))

const hover = (cell: BayCell, e: MouseEvent): void => emit('hover', { cell, x: e.clientX, y: e.clientY, onKg: props.weight?.marked.get(cell.slotId) })

/** The property modes fill a cell with the colour the 3D view uses for that value (the state shows in marks over it); by weight it is a shade. */
function cellStyle(c: BayCell): Record<string, string> | undefined {
  const kg = kgOf(c)
  if (kg > 0) return { '--shade': `${Math.round(100 * shadeOf(kg))}%` }
  return c.colour === null ? undefined : { backgroundColor: c.colour }
}

/** By weight, cells under this width (CSS px) hide their number (the container query of `.t`): then a line says how to read it. */
const READABLE_PX = 16
const panels = ref<HTMLElement | null>(null)
const cellPx = ref(Infinity)
const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
  cellPx.value = panels.value?.querySelector('.pos')?.clientWidth || Infinity
})
onMounted(() => panels.value && sizes?.observe(panels.value))
onBeforeUnmount(() => sizes?.disconnect())

/** `default` shows the state of each cell; every other mode is the Colour by menu's. */
const stateMode = computed(() => store.colourBy === 'default')

function legendText(key: string): string {
  return stateMode.value ? statusText(key as CellStatus, store.bayPlan) : colourKeyLabel(store.colourBy, key)
}
</script>

<template>
  <div
    class="plan"
    :class="[`plan-${view.plan}`, { 'by-weight': weight }]"
  >
    <p
      v-if="view.rob"
      class="rob-note"
      data-testid="tt-bay-rob-note"
    >
      {{ t('bayViewer.robBay') }}
    </p>
    <div
      ref="panels"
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
                ><span
                  v-if="kgOf(c) > 0"
                  class="t"
                >{{ tonnes(kgOf(c)) }}</span></span>
              </div>
            </div>
          </div>
          <div
            v-if="si === 0"
            class="hatch-line"
            aria-hidden="true"
          />
        </template>
        <div
          v-if="weight"
          class="section stacks"
          :data-testid="`tt-bay-stacks-${panel.half}`"
          :style="{ '--cols': weight.stacksKg.length }"
          :aria-label="t(`bayViewer.weight.stacks.${weight.drawn}` as MessageKey)"
          role="group"
        >
          <div class="tier">
            <span />
            <span
              v-for="(kg, i) in weight.stacksKg"
              :key="i"
              class="stack"
            >
              <span
                class="bar"
                :style="{ '--of-heaviest': `${Math.round((100 * kg) / heaviest)}%` }"
              />
              <span class="total">{{ kg > 0 ? tonnes(kg) : '' }}</span>
            </span>
          </div>
        </div>
      </div>
    </div>

    <p
      v-if="weight"
      class="stacks-note"
      data-testid="tt-bay-stacks-note"
    >
      {{ t(`bayViewer.weight.stacks.${weight.drawn}` as MessageKey) }}
      <strong
        v-if="cellPx < READABLE_PX"
        data-testid="tt-bay-too-small"
      >{{ t('bayViewer.weight.tooSmall') }}</strong>
    </p>

    <ul
      class="legend"
      data-testid="tt-bay-legend"
      :aria-label="t('bayViewer.legend')"
    >
      <template v-if="weight">
        <li>
          {{ store.fmt.mass(SHADE_RANGE_T[0], 0) }}
          <span class="shades" />
          {{ store.fmt.mass(SHADE_RANGE_T[1], 0) }}
        </li>
        <li>
          <span class="cell swatch weighed heavy" />
          {{ t('bayViewer.weight.keyHeavy', { mass: heavyBy }) }}
        </li>
        <li>
          <span
            class="cell swatch weighed"
            :class="store.bayPlan === 'load' ? 'st-planned-load' : 'st-done'"
          />
          {{ store.bayPlan === 'load' ? t('bayViewer.weight.keyToLoad') : statusText('done', 'discharge') }}
        </li>
        <li>
          <span class="cell swatch weighed st-in-progress" />
          {{ statusText('in-progress', store.bayPlan) }}
        </li>
        <li>
          <span class="cell swatch weighed coloured st-rob" />
          {{ statusText('rob', store.bayPlan) }}
        </li>
      </template>
      <li
        v-for="l in weight ? [] : view.legend"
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
          :class="[`st-planned-${store.bayPlan}`, { weighed: weight }]"
          data-continuation="true"
        />
        {{ t('bayViewer.legendContinuation') }}
      </li>
      <li v-if="weight">
        {{ t('bayViewer.weight.key3d') }}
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
          {{ m === 'default' || m === 'weight' ? t(m === 'weight' ? 'bayViewer.mode.weight' : 'bayViewer.mode.status') : t(`colourBy.mode.${m}` as MessageKey) }}
        </option>
      </select>
    </label>
  </div>
</template>

<style scoped>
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

/* State marks that survive any fill: ring = in progress, a tick (faded by a property) = done, stripes = ROB, dashed = still to load. */
.cell.st-planned-load.coloured {
  border: 1px dashed var(--tt-text);
}
.cell.st-in-progress {
  box-shadow: 0 0 0 2px var(--tt-panel-strong), 0 0 0 4px var(--bv-in-progress);
  z-index: 1;
  animation: bv-pulse 0.9s ease-in-out infinite alternate;
}
.cell.st-done.coloured {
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
.cell[data-continuation='true'].st-done.coloured,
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

/*
 * By weight (#512): one hue, light to dark, with the tonnes in the cell while it is wide enough to read them. The marks
 * leave the number free: red outline = on a much lighter box, dashed = not loaded yet, faded = discharged, cut corner = ROB.
 */
.by-weight {
  --lightest: color-mix(in srgb, var(--tt-ramp-0) 50%, white);
  --ink-on-light: color-mix(in srgb, var(--tt-ramp-4) 45%, black);
}

.cell.weighed {
  display: grid;
  place-items: center;
  container-type: inline-size;
  background: color-mix(in srgb, var(--tt-ramp-4) var(--shade, 35%), var(--lightest));
  color: var(--ink-on-light);
  opacity: 1;
}
.cell.weighed.dark {
  color: white;
}
.cell.weighed.st-planned-load {
  border: 1px dashed var(--tt-text);
}
.cell.weighed.st-rob {
  --cut: min(7px, 36%);
  clip-path: polygon(var(--cut) 0, 100% 0, 100% 100%, 0 100%, 0 var(--cut));
}
.cell.weighed.heavy::before {
  content: '';
  position: absolute;
  inset: -1px;
  border: 2px solid var(--tt-danger);
  border-radius: 3px;
}
.plan-discharge .cell.weighed.st-done {
  opacity: 0.45;
}
.cell.weighed[data-continuation='true'] {
  opacity: 0.55;
}
.cell.weighed.st-done::after {
  content: none;
}

.swatch.weighed.st-in-progress {
  box-shadow: 0 0 0 2px var(--bv-in-progress);
}

.t {
  display: none;
  font-size: clamp(0.65rem, 46cqw, 0.95rem);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  line-height: 1;
}

@container (min-width: 16px) {
  .t {
    display: block;
  }
}

.shades {
  width: 5.5rem;
  height: 12px;
  border-radius: 3px;
  background: linear-gradient(to right, var(--lightest), var(--tt-ramp-4));
}

.stack {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  min-width: 0;
  container-type: inline-size;
}

.bar {
  display: flex;
  align-items: flex-end;
  width: 100%;
  height: 26px;
}

.bar::before {
  content: '';
  width: 100%;
  height: var(--of-heaviest);
  border-radius: 2px 2px 0 0;
  background: var(--tt-text-faint);
}

/* A narrow stack has no room for three digits side by side: its total stands on end. */
.total {
  height: 1.7rem;
  font-size: 0.65rem;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  writing-mode: vertical-rl;
}

@container (min-width: 21px) {
  .total {
    height: auto;
    font-size: clamp(0.65rem, 40cqw, 0.875rem);
    writing-mode: horizontal-tb;
  }
}

.stacks-note {
  margin: 0.3rem 0 0;
  color: var(--tt-text-muted);
  text-wrap: pretty;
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

/*
 * Resized by the user: the cross-sections fill the panel, in width and height. The panels box takes the height left over
 * and is a size container, so a cell can be cut from both; `--fixed` is what stands over and between the tiers. Below its
 * least height the content scrolls. In one column (below) they fill the width alone.
 */
.sized .section {
  --cell-max: 60px;
}

@container bay-content (min-width: 761px) {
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

  /* and the stack totals under it */
  .sized .by-weight .panels {
    --fixed: 9rem;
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
</style>
