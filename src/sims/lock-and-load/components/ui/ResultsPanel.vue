<script setup lang="ts">
/** The results screen (LL7): medal, time, PB delta, next medal target, stats and the coin breakdown, from
 * `presentResults`. The one big celebration is here, never mid-move. */
import { computed } from 'vue'
import type { ResultsView } from '../../modules/presentation'
import { S } from '../../modules/strings'

const props = defineProps<{ results: ResultsView; hasNext: boolean }>()
defineEmits<{ restart: []; next: []; levels: []; expert: [] }>()

const STAR = 'M0-18l5.3 10.8 11.9 1.7-8.6 8.4 2 11.9L0 9.2l-10.6 5.6 2-11.9-8.6-8.4 11.9-1.7z'
const stars = computed(() =>
  Array.from({ length: props.results.stars }, (_, i) => 60 + (i - (props.results.stars - 1) / 2) * 15),
)
</script>

<template>
  <div
    class="lpanel"
    data-testid="ll-result-panel"
  >
    <div class="lleft">
      <svg
        class="medal-svg"
        :class="results.medal"
        viewBox="0 0 120 120"
        aria-hidden="true"
      >
        <path
          class="ribbon"
          d="M38 6h18l10 30H48z"
        />
        <path
          class="ribbon dark"
          d="M82 6H64L54 36h18z"
        />
        <circle
          class="rim"
          cx="60"
          cy="72"
          r="38"
        />
        <circle
          class="face"
          cx="60"
          cy="72"
          r="32"
        />
        <path
          v-for="x in stars"
          :key="x"
          class="star"
          :transform="`translate(${x} 72) scale(.42)`"
          :d="STAR"
        />
      </svg>
      <div
        class="lmed"
        data-testid="ll-medal"
      >
        {{ results.medalName }}
      </div>
      <div class="tt">
        {{ results.time }}
      </div>
      <span
        class="delta"
        :class="{ slow: results.delta.slow }"
      >{{ results.delta.text }}</span>
      <span
        v-if="results.assisted"
        class="delta assisted"
        data-testid="ll-assisted"
      >{{ S.assisted }}</span>
    </div>
    <div class="lright">
      <h3>{{ results.heading }}</h3>
      <div class="next">
        {{ results.next }}
      </div>
      <div class="stats">
        <div
          v-for="s in results.stats"
          :key="s.label"
        >
          {{ s.label }}<b>{{ s.value }}</b>
        </div>
      </div>
      <div
        class="earn"
        data-testid="ll-earn"
      >
        <template
          v-for="row in results.breakdown"
          :key="row.label"
        >
          <span>{{ row.label }}</span><span>{{ row.amount }}</span>
        </template>
        <span class="tot">{{ S.earnTotal }}</span><span class="tot">{{ results.total }}</span>
      </div>
    </div>
    <div class="lbtns">
      <button
        type="button"
        class="gbtn sec"
        data-testid="ll-restart"
        @click="$emit('restart')"
      >
        {{ S.restart }}
      </button>
      <button
        type="button"
        class="gbtn sec"
        data-testid="ll-results-levels"
        @click="$emit('levels')"
      >
        {{ S.levels }}
      </button>
      <button
        type="button"
        class="gbtn sec"
        data-testid="ll-results-expert"
        @click="$emit('expert')"
      >
        {{ S.watchExpert }}
      </button>
      <button
        v-if="hasNext"
        type="button"
        class="gbtn pri"
        data-testid="ll-next"
        @click="$emit('next')"
      >
        {{ S.nextLevel }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.lpanel {
  background: var(--ll-white);
  color: var(--ll-ink);
  border-radius: 20px;
  padding: 14px 18px 16px;
  width: min(32em, 92%);
  max-height: 92%;
  overflow-y: auto;
  display: grid;
  grid-template-columns: 9em 1fr;
  gap: 5px 18px;
  box-shadow: 0 6px 0 var(--ll-shadow);
  animation: pop 0.3s ease-out;
}
@keyframes pop {
  from {
    transform: scale(0.85);
    opacity: 0;
  }
}
@media (prefers-reduced-motion: reduce) {
  .lpanel {
    animation: none;
  }
}
@media (max-width: 420px) {
  .lpanel {
    grid-template-columns: 1fr;
  }
}
.lleft {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}
.medal-svg {
  width: 6.2em;
  height: 6.2em;
}
.ribbon {
  fill: var(--ll-ribbon);
}
.ribbon.dark {
  fill: var(--ll-ribbon-dark);
}
.star {
  fill: var(--ll-white);
}
.bronze .rim {
  fill: var(--ll-bronze);
}
.bronze .face {
  fill: var(--ll-bronze-face);
}
.silver .rim {
  fill: var(--ll-silver);
}
.silver .face {
  fill: var(--ll-silver-face);
}
.gold .rim {
  fill: var(--ll-gold);
}
.gold .face {
  fill: var(--ll-gold-face);
}
.master .rim {
  fill: var(--ll-master);
}
.master .face {
  fill: var(--ll-master-face);
}
.lmed {
  font-weight: 700;
  font-size: 15px;
  color: var(--ll-muted);
}
.tt {
  font-size: 34px;
  font-weight: 800;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}
.delta {
  background: var(--ll-good-bg);
  color: var(--ll-good);
  border-radius: 999px;
  padding: 2px 11px;
  font-weight: 600;
  font-size: 13px;
  white-space: nowrap;
}
.delta.assisted {
  background: var(--ll-panel-soft);
  color: var(--ll-muted);
}
.delta.slow {
  background: var(--ll-slow-bg);
  color: var(--ll-slow);
}
.lright {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}
.lright h3 {
  margin: 0;
  font-size: 16px;
  color: var(--ll-muted);
  font-weight: 600;
}
.next {
  font-size: 13px;
  color: var(--ll-muted);
}
.stats {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 4px;
}
.stats div {
  background: var(--ll-panel-soft);
  border-radius: 8px;
  font-size: 11px;
  padding: 5px 7px;
  color: var(--ll-muted);
}
.stats b {
  display: block;
  font-size: 17px;
  color: var(--ll-ink);
}
.earn {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 2px 10px;
  background: var(--ll-panel-soft);
  border-radius: 8px;
  font-size: 12px;
  padding: 6px 10px;
  font-variant-numeric: tabular-nums;
}
.earn span:nth-child(even) {
  text-align: right;
  font-weight: 600;
}
.earn .tot {
  border-top: 1px solid var(--ll-silver-face);
  padding-top: 3px;
  font-weight: 800;
}
.lbtns {
  grid-column: 1 / -1;
  display: grid;
  grid-template-columns: 1fr 1.6fr;
  gap: 10px;
  margin-top: 5px;
}
.gbtn {
  border: 0;
  font-weight: 800;
  font-size: 16px;
  border-radius: 999px;
  padding: 10px 0;
  cursor: pointer;
  color: var(--ll-white);
}
.gbtn.pri {
  background: var(--ll-go);
  box-shadow: 0 4px 0 var(--ll-go-dark);
}
.gbtn.sec {
  background: var(--ll-pill-dark);
}
.gbtn:only-child {
  grid-column: 1 / -1;
}
</style>
