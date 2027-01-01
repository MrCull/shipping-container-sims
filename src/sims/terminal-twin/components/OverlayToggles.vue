<script setup lang="ts">
import { computed, ref } from 'vue'
import TtIcon from './ui/TtIcon.vue'
import ColourByMenu from './ColourByMenu.vue'
import { useTwinStore } from '../store/twinStore'
import { useHudMenu } from '../composables/useHudMenu'
import { useHudStore } from '../store/hudStore'
import type { OverlayState } from '../modules/overlays'
import { t, type MessageKey } from '../i18n/messages'
import { hasRoadTrucks, viewsOf, type ViewPresetName } from '../modules/viewPresets'

const store = useTwinStore()
const hud = useHudStore()
const overlayRoot = ref<HTMLElement | null>(null)
const { open: overlaysOpen, toggle: toggleMenu } = useHudMenu('overlays', overlayRoot)

const toggles: { key: keyof OverlayState; label: MessageKey; title: MessageKey }[] = [
  { key: 'laneGraph', label: 'overlays.laneGraph', title: 'overlays.laneGraphHint' },
  { key: 'reservations', label: 'overlays.reservations', title: 'overlays.reservationsHint' },
  { key: 'ascRail', label: 'overlays.ascRail', title: 'overlays.ascRailHint' },
  { key: 'occupancy', label: 'overlays.occupancy', title: 'overlays.occupancyHint' },
  { key: 'labels', label: 'overlays.labels', title: 'overlays.labelsHint' },
]

/** Only the views this scenario has (#650); all of them until one is loaded. */
const views = computed(() => ALL_VIEWS.filter((v) => !store.config || viewsOf(store.config).includes(v.preset)))
const ALL_VIEWS: { preset: ViewPresetName; label: MessageKey; title: MessageKey }[] = [
  { preset: 'quay', label: 'view.quay', title: 'view.quayHint' },
  { preset: 'yard', label: 'view.yard', title: 'view.yardHint' },
  { preset: 'gate', label: 'view.gate', title: 'view.gateHint' },
  { preset: 'trains', label: 'view.trains', title: 'view.trainsHint' },
  { preset: 'overview', label: 'view.overview', title: 'view.overviewHint' },
]

const activeCount = computed(() => toggles.filter((item) => store.overlays[item.key]).length)

function toggle(key: keyof OverlayState): void {
  store.setOverlays({ [key]: !store.overlays[key] })
}

/** On a phone the open bar would lie over the panel, so it folds away. */
function toggleGatehouse(): void {
  if (store.gatehouseOpen) return store.closeGatehouse()
  void store.openGatehouse()
  if (window.matchMedia('(max-width: 720px)').matches) hud.toggle('overlayBar')
}
</script>

<template>
  <button
    v-if="hud.collapsed.overlayBar"
    type="button"
    class="hud-pill overlays-pill"
    data-testid="tt-overlays-expand"
    :aria-label="t('overlays.group')"
    :aria-expanded="false"
    @click="hud.toggle('overlayBar')"
  >
    {{ t('overlays.label') }} <TtIcon name="up" />
  </button>
  <div
    v-else
    class="overlays"
    data-hud-region="overlayBar"
    role="group"
    :aria-label="t('overlays.group')"
  >
    <button
      type="button"
      class="hud-pill collapse"
      data-testid="tt-overlays-collapse"
      :title="t('hud.collapseOverlayBar')"
      :aria-label="t('hud.collapseOverlayBar')"
      :aria-expanded="true"
      @click="hud.toggle('overlayBar')"
    >
      <TtIcon name="down" />
    </button>
    <div
      ref="overlayRoot"
      class="overlay-menu"
      data-tt-popup
    >
      <button
        type="button"
        class="toggle"
        :class="{ on: overlaysOpen || activeCount > 0 }"
        :aria-expanded="overlaysOpen"
        aria-haspopup="true"
        :title="t('overlays.menuHint')"
        data-testid="tt-overlays-menu"
        @click="toggleMenu()"
      >
        <TtIcon name="eye" />
        {{ t('overlays.label') }}
        <span
          v-if="activeCount > 0"
          class="count"
        >{{ t('overlays.on', { count: activeCount }) }}</span>
      </button>
      <div
        v-if="overlaysOpen"
        class="overlay-pop"
        role="group"
        :aria-label="t('overlays.group')"
        data-testid="tt-overlays-panel"
      >
        <button
          v-for="item in toggles"
          :key="item.key"
          type="button"
          class="toggle"
          :class="{ on: store.overlays[item.key] }"
          :aria-pressed="store.overlays[item.key]"
          :title="t(item.title)"
          @click="toggle(item.key)"
        >
          <span
            class="dot"
            aria-hidden="true"
          />
          {{ t(item.label) }}
        </button>
      </div>
    </div>
    <span
      class="sep"
      aria-hidden="true"
    />
    <span class="label">{{ t('view.label') }}</span>
    <button
      v-for="item in views"
      :key="item.preset"
      type="button"
      class="toggle view place"
      :class="{ wide: views.length === 2 }"
      :data-testid="`tt-view-${item.preset}`"
      :title="t(item.title)"
      @click="store.setViewPreset(item.preset)"
    >
      {{ t(item.label) }}
    </button>
    <button
      v-if="!store.config || hasRoadTrucks(store.config)"
      type="button"
      class="toggle view"
      :class="{ on: store.followNextPending }"
      :aria-pressed="store.followNextPending"
      data-testid="tt-follow-next-truck"
      :title="t('followNext.hint')"
      @click="store.followNextTruck()"
    >
      <span
        class="dot"
        aria-hidden="true"
      />
      {{ t('followNext.label') }}
    </button>
    <button
      v-if="store.config?.landside"
      type="button"
      class="toggle view"
      :class="{ on: store.gatehouseOpen }"
      :aria-pressed="store.gatehouseOpen"
      data-testid="tt-gatehouse-button"
      :title="t('gatehouse.open')"
      @click="toggleGatehouse()"
    >
      <TtIcon name="list" />
      {{ t('gatehouse.button') }}
    </button>
    <span
      class="sep"
      aria-hidden="true"
    />
    <ColourByMenu />
  </div>
</template>

<style scoped>
.overlays-pill {
  grid-column: 2;
  grid-row: 3;
  justify-self: center;
  align-self: end;
  position: relative;
  z-index: 9;
  margin-bottom: 1rem;
}

.overlays .collapse {
  min-height: 1.9rem;
  border-color: transparent;
  background: transparent;
}

.overlays {
  grid-column: 2;
  grid-row: 3;
  justify-self: center;
  align-self: end;
  position: relative;
  max-width: calc(100% - 1.6rem);
  margin-bottom: 0.7rem;
  z-index: 9;
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  align-items: center;
  gap: 0.2rem;
  padding: 0.25rem 0.35rem;
  border: 1px solid var(--tt-border);
  border-radius: calc(var(--tt-radius) + 2px);
  background: var(--tt-panel);
  box-shadow: var(--tt-shadow);
  font-size: var(--tt-text-sm);
  color: var(--tt-text);
}

/* While one of its menus is open, above the bay viewer (9, later in the page): they open upwards from this bar. */
.overlays:has(.overlay-pop, [data-testid='tt-colour-by'][aria-expanded='true']) {
  z-index: 10;
}

.overlay-menu {
  position: relative;
}

.overlay-pop {
  position: absolute;
  bottom: calc(100% + 0.55rem);
  left: 0;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 1px;
  padding: 0.4rem;
  background: var(--tt-surface-raised);
  border: 1px solid var(--tt-border-strong);
  border-radius: var(--tt-radius);
  box-shadow: var(--tt-shadow-lg);
}

.overlay-pop .toggle {
  white-space: nowrap;
}

.count {
  color: var(--tt-accent);
  font-size: var(--tt-text-xs);
  font-weight: 600;
}

.label {
  color: var(--tt-text-faint);
  font-size: var(--tt-text-xs);
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  margin: 0 0.3rem 0 0.2rem;
}

.toggle {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  height: 1.9rem;
  padding: 0 0.65rem;
  border: 1px solid transparent;
  border-radius: var(--tt-radius-sm);
  background: transparent;
  color: var(--tt-text-muted);
  font-size: var(--tt-text-sm);
  font-weight: 500;
  transition:
    background 0.12s var(--tt-ease),
    color 0.12s var(--tt-ease);
}

.toggle:hover {
  background: var(--tt-control-hover);
  color: var(--tt-text);
}

.toggle.on {
  border-color: var(--tt-accent-line);
  background: var(--tt-accent-soft);
  color: var(--tt-text);
}

.sep {
  width: 1px;
  align-self: stretch;
  background: var(--tt-hairline);
  margin: 0.2rem 0.3rem;
}

.dot {
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 50%;
  border: 1.5px solid var(--tt-text-faint);
}

.toggle.on .dot {
  background: var(--tt-accent);
  border-color: var(--tt-accent);
  box-shadow: 0 0 0 3px var(--tt-accent-soft);
}

@media (pointer: coarse) {
  .toggle,
  .overlays .collapse {
    min-height: 2.5rem;
  }
}

/* A phone: the whole width, the four views in one row and the rest in pairs under it. */
@media (max-width: 720px) {
  .overlays {
    grid-column: 1 / -1;
    justify-self: stretch;
    max-width: none;
    margin-inline: 0.8rem;
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 0.3rem;
  }

  .sep,
  .label {
    display: none;
  }

  .toggle {
    width: 100%;
    justify-content: center;
    padding: 0 0.4rem;
    border-color: var(--tt-hairline);
  }

  .overlays > * {
    grid-column: span 2;
  }

  .overlays > .place {
    grid-column: span 1;
    order: -1;
  }

  .overlays > .place.wide {
    grid-column: span 2;
  }

  /* its panel hangs from its right edge */
  .overlays > :deep(.colour-by) {
    grid-column: 3 / span 2;
  }

  .overlays > .collapse {
    grid-column: 1 / -1;
    order: 1;
    min-height: 1.9rem;
  }

  .overlay-pop .toggle {
    justify-content: flex-start;
  }
}
</style>
