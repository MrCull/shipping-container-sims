<script setup lang="ts">
/** Gatehouse overview, where trucks are served beside the gate (#577): who stands on each truck place, and what each shuttle that serves them is doing. */
import { computed } from 'vue'
import { carrierDoing } from '../modules/landMachines'
import type { TruckPlacesNow } from '../modules/truckPlaces'
import { useTwinStore } from '../store/twinStore'
import { t } from '../i18n/messages'

const props = defineProps<{ now: TruckPlacesNow; nowS: number }>()
const store = useTwinStore()
const num = (n: number): string => store.fmt.number(n, 0)

const taken = computed(() => props.now.places.filter((p) => p.truck !== null).length)
const working = computed(() => props.now.carriers.filter((c) => c.state !== 'free').length)
const stood = (atS: number): string => (props.nowS - atS < 60 ? t('gatehouse.underMinute') : t('gatehouse.minutes', { n: num((props.nowS - atS) / 60) }))
</script>

<template>
  <section data-testid="tt-gate-places">
    <h3>
      {{ t('gatehouse.places') }}
      <span>{{ t(store.config?.rail ? 'gatehouse.places.noteTrains' : 'gatehouse.places.note', { n: num(taken), of: num(now.places.length), busy: num(working), all: num(now.carriers.length) }) }}</span>
    </h3>
    <ul class="places">
      <li
        v-for="(p, i) in now.places"
        :key="p.id"
        :class="{ here: p.truck && p.truck.atS !== null, due: p.truck && p.truck.atS === null }"
      >
        <span class="n">{{ i + 1 }}</span>
        <template v-if="p.truck">
          <button
            type="button"
            :title="t('gatehouse.showTruck', { id: p.truck.id })"
            @click="store.select(p.truck.id)"
          >
            {{ p.truck.id }}
          </button>
          <span>{{ p.truck.atS === null ? t('gatehouse.places.coming') : stood(p.truck.atS) }}</span>
          <span
            v-if="p.truck.step && (p.truck.atS !== null || p.truck.step.wait.startsWith('pick'))"
            class="wait"
          >{{ t(`gatehouse.places.wait.${p.truck.step.wait}`, { block: p.truck.step.blockId ?? '' }) }}</span>
        </template>
        <span v-else>{{ t('gatehouse.places.empty') }}</span>
      </li>
    </ul>
    <ul
      class="shuttles"
      data-testid="tt-gate-shuttles"
    >
      <li
        v-for="c in now.carriers"
        :key="c.id"
        :class="`is-${c.state}`"
      >
        <button
          type="button"
          :title="t('gatehouse.showTruck', { id: c.id })"
          @click="store.select(c.id)"
        >
          {{ c.id }}
        </button>
        <span>{{ carrierDoing(c) }}</span>
      </li>
    </ul>
  </section>
</template>

<style scoped>
h3 {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.15rem 0.6rem;
  margin-bottom: 0.6rem;
  font-size: var(--tt-text-md);
  font-weight: 700;
}

h3 span {
  color: var(--tt-text-muted);
  font-size: var(--tt-text-sm);
  font-weight: 400;
}

ul {
  display: grid;
  gap: 0.4rem;
}

.places {
  grid-template-columns: repeat(auto-fit, minmax(5.4rem, 1fr));
}

.places li {
  position: relative;
  display: flex;
  flex-direction: column;
  min-height: 3.6rem;
  justify-content: flex-start;
  padding: 0.35rem 0.55rem;
  border: 1px dashed var(--tt-border);
  border-radius: var(--tt-radius);
  color: var(--tt-text-muted);
}

.places li.here,
.places li.due {
  border-style: solid;
  background: var(--tt-control);
}

.places li.here {
  border-color: var(--tt-accent);
}

.wait {
  margin-top: 0.2rem;
  color: var(--tt-text);
  font-size: var(--tt-text-xs, 0.75rem);
  line-height: 1.3;
}

.n {
  position: absolute;
  top: 0.25rem;
  right: 0.45rem;
  color: var(--tt-text-faint);
  font-size: var(--tt-text-xs, 0.75rem);
}

.shuttles {
  grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
  margin-top: 0.75rem;
}

.shuttles li {
  display: flex;
  gap: 0.5rem;
}

.shuttles .is-free span {
  color: var(--tt-text-muted);
}

button {
  align-self: flex-start;
  padding: 0;
  border: 0;
  background: none;
  color: var(--tt-text);
  font: inherit;
  font-weight: 650;
  cursor: pointer;
}

button:hover {
  text-decoration: underline;
}
</style>
