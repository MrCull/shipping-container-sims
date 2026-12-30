<script setup lang="ts">
/** The ships at the terminal: how far each at the quay is, with its cranes, and what waits at anchor. */
import InfoLink from './InfoLink.vue'
import type { OverviewShip } from '../../modules/infoOverview'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

defineProps<{ ships: readonly OverviewShip[] }>()
const store = useTwinStore()
const count = (n: number): string => store.fmt.number(n, 0)
</script>

<template>
  <ul
    v-if="ships.length > 0"
    class="list"
    data-testid="tt-info-ships"
  >
    <li
      v-for="s in ships"
      :key="s.id"
      :data-id="s.id"
    >
      <div class="line">
        <InfoLink
          class="ship"
          :to="{ panel: 'ship', vesselId: s.id, mode: 'ship' }"
        >
          {{ s.name }}
        </InfoLink>
        <span>{{ s.at === 'quay' ? t('info.overview.shipDone', { n: count(s.done), of: count(s.boxes) }) : t('info.overview.shipAnchor', { n: count(s.boxes) }) }}</span>
      </div>
      <template v-if="s.at === 'quay'">
        <span
          class="track"
          aria-hidden="true"
        ><i
          class="state-move"
          :style="{ width: `${(100 * s.done) / Math.max(1, s.boxes)}%` }"
        /></span>
        <p class="note cranes">
          <template v-if="s.cranes.length > 0">
            {{ t('info.overview.itsCranes') }}
            <InfoLink
              v-for="c in s.cranes"
              :key="c"
              :to="{ page: 'machine', id: c }"
            >
              {{ c }}
            </InfoLink>
          </template>
          <template v-else>
            {{ t('info.overview.noCranes') }}
          </template>
        </p>
      </template>
    </li>
  </ul>
  <p
    v-else
    class="note"
  >
    {{ t('info.overview.noShips') }}
  </p>
</template>

<style scoped src="./infoPage.css"></style>
<style scoped>
.line {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0 1rem;
}

.ship {
  font-weight: 600;
}

.track {
  display: block;
  height: 0.5rem;
  margin: 0.35rem 0;
  overflow: hidden;
  border-radius: 3px;
  background: var(--tt-surface-sunken);
}

.track i {
  display: block;
  height: 100%;
  background: var(--state);
}

.cranes {
  display: flex;
  flex-wrap: wrap;
  gap: 0 0.6rem;
}
</style>
