<script setup lang="ts">
/**
 * The ten longest waits of boxes (#642), worked out in the worker when asked for. The rows live in this card, and the card
 * goes with the report: a reset, rewind or new run clears them, and an answer that comes later finds no card.
 */
import { computed, shallowRef } from 'vue'
import type { BoxWait } from '../../engine'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

const props = defineProps<{ warmUp: boolean }>()
const store = useTwinStore()
const waits = shallowRef<BoxWait[] | null>(null)
const busy = shallowRef(false)
const failed = shallowRef(false)

async function find(): Promise<void> {
  busy.value = true
  failed.value = false
  try {
    waits.value = await store.longestWaits()
  } catch {
    failed.value = true
  } finally {
    busy.value = false
  }
}

const rows = computed(() =>
  (waits.value ?? []).map((w) => {
    const at = store.fmt.shortClock(store.choice.startDateTime, w.startS)
    return {
      key: `${w.path}|${w.stage}|${w.containerId}|${w.startS}`,
      id: w.containerId,
      path: t(`report.waits.path.${w.path}`),
      // a discharge box that waits at the crane hangs from it, until the quay under it is free
      stage: t(`report.waits.stage.${w.path === 'discharge' && w.stage === 'sts' ? 'place' : w.stage}`),
      start: `${at.day} ${at.time}`,
      time: store.fmt.duration(w.seconds),
      end: t(w.open ? 'report.waits.open' : 'report.waits.over'),
    }
  }),
)
</script>

<template>
  <section
    class="card"
    data-testid="tt-report-waits"
  >
    <h3>{{ t('report.waits') }}</h3>
    <p class="muted">
      {{ t(props.warmUp ? 'report.waits.scopeWarmUp' : 'report.waits.scope') }}
    </p>
    <p
      v-if="failed"
      class="muted"
      role="alert"
    >
      {{ t('report.waits.failed') }}
    </p>
    <button
      v-if="waits === null"
      type="button"
      class="export-btn"
      :disabled="busy"
      data-testid="tt-report-waits-find"
      @click="find"
    >
      {{ t(busy ? 'report.waits.busy' : 'report.waits.find') }}
    </button>
    <p
      v-else-if="rows.length === 0"
      class="muted"
      data-testid="tt-report-waits-none"
    >
      {{ t('report.waits.none') }}
    </p>
    <div
      v-else
      class="scroll"
    >
      <table>
        <thead>
          <tr>
            <th
              v-for="c in (['box', 'move', 'for', 'from', 'time', 'end'] as const)"
              :key="c"
            >
              {{ t(`report.waits.col.${c}`) }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="r in rows"
            :key="r.key"
          >
            <th scope="row">
              <button
                type="button"
                class="box-link"
                :title="t('report.waits.select')"
                @click="store.select(r.id)"
              >
                {{ r.id }}
              </button>
            </th>
            <td>{{ r.path }}</td>
            <td>{{ r.stage }}</td>
            <td>{{ r.start }}</td>
            <td>{{ r.time }}</td>
            <td>{{ r.end }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<style scoped src="./report.css"></style>

<style scoped>
.box-link {
  padding: 0;
  border: 0;
  background: none;
  color: var(--tt-accent);
  cursor: pointer;
  font: inherit;
  text-decoration: underline;
}
</style>
