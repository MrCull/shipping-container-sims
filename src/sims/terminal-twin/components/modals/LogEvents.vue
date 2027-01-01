<script setup lang="ts">
import { t } from '../../i18n/messages'
import type { EventLine, PathList } from '../../modules/logComparison'

/** Events of two logs under each other, with the paths at which the marked ones differ (#660). */
export interface LogRow extends EventLine {
  /** Null for an event of both logs. */
  log: string | null
  /** One of the two that differ. */
  marked: boolean
}
defineProps<{ paths: PathList; rows: LogRow[]; timeText: (s: number) => string }>()
</script>

<template>
  <div class="events">
    <p
      v-if="paths.shown.length"
      class="muted"
    >
      {{ t('logs.raw.paths') }}
      <code
        v-for="p in paths.shown"
        :key="p"
      >{{ p }}</code>
      {{ paths.more > 0 ? t('logs.raw.more', { n: paths.more }) : '' }}
    </p>
    <div
      v-if="rows.length"
      class="scroll"
    >
      <table>
        <thead>
          <tr>
            <th scope="col">
              {{ t('logs.col.log') }}
            </th>
            <th scope="col">
              {{ t('logs.col.seq') }}
            </th>
            <th scope="col">
              {{ t('logs.col.time') }}
            </th>
            <th
              scope="col"
              class="text"
            >
              {{ t('logs.col.type') }}
            </th>
            <th
              scope="col"
              class="text"
            >
              {{ t('logs.col.data') }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="(r, i) in rows"
            :key="i"
            :class="{ marked: r.marked }"
          >
            <th scope="row">
              {{ r.log ?? t('logs.both') }}
            </th>
            <td>{{ r.seq }}</td>
            <td class="time">{{ timeText(r.t) }}</td>
            <td class="text">
              {{ r.type }}
            </td>
            <td class="text data">
              {{ r.text }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<style scoped src="./runsDialog.css"></style>
<style scoped>
td,
th {
  vertical-align: top;
}

.text {
  text-align: left;
}

.time {
  white-space: nowrap;
}

.data {
  min-width: 16rem;
  font-family: var(--tt-font-mono);
  font-size: 0.7rem;
  overflow-wrap: anywhere;
}

.marked > * {
  font-weight: 650;
  background: var(--tt-surface-sunken);
}
</style>
