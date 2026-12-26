<script setup lang="ts">
/** The performance panel: live figures and the Benchmark button. Opened by the FPS chip, the Stats button or P; stays up while a benchmark runs. */
import { usePerfStore } from '../store/perfStore'
import { useTwinStore } from '../store/twinStore'
import { useFrameBenchmark } from '../composables/useFrameBenchmark'
import { t, type MessageKey } from '../i18n/messages'

const perf = usePerfStore()
const store = useTwinStore()
const bench = useFrameBenchmark()
</script>

<template>
  <div
    v-if="perf.overlayVisible || perf.benchmark"
    class="perf-readout"
    role="group"
    :aria-label="t('perf.overlay')"
  >
    <div
      v-if="perf.overlayVisible"
      class="readout"
      role="status"
      data-testid="tt-perf-overlay"
    >
      <span class="k">{{ t('perf.fps') }}</span>
      <span
        class="v"
        data-testid="tt-perf-fps"
      >{{ store.fmt.number(perf.stats.fps, 0) }}</span>
      <span class="k">{{ t('perf.drawCalls') }}</span>
      <span
        class="v"
        data-testid="tt-perf-calls"
      >{{ store.fmt.number(perf.stats.calls, 0) }}</span>
      <span class="k">{{ t('perf.triangles') }}</span>
      <span
        class="v"
        data-testid="tt-perf-triangles"
      >{{ store.fmt.number(perf.stats.triangles, 0) }}</span>
      <span class="k">{{ t('perf.cpu') }}</span>
      <span
        class="v"
        data-testid="tt-perf-cpu"
      >{{ store.fmt.number(perf.stats.cpuMs, 1) }}</span>
      <span class="k">{{ t('perf.boxesPosed') }}</span>
      <span
        class="v"
        data-testid="tt-perf-boxes"
      >{{ store.fmt.number(perf.stats.boxesPosed, 0) }}</span>
      <span class="k">{{ t('perf.instanceBytes') }}</span>
      <span
        class="v"
        data-testid="tt-perf-upload"
      >{{ store.fmt.number(perf.stats.instanceBytes / 1024, 0) }}</span>
      <span class="k">{{ t('perf.heroEquipment') }}</span>
      <span
        class="v"
        data-testid="tt-perf-hero-equipment"
      >{{ store.fmt.number(perf.stats.heroEquipment, 0) }}</span>
      <span class="k">{{ t('perf.level') }}</span>
      <span
        class="v"
        data-testid="tt-perf-level"
      >{{ t(`perf.quality.${perf.effective}` as MessageKey) }}</span>
      <span class="k">{{ t('perf.rung') }}</span>
      <span
        class="v"
        data-testid="tt-perf-rung"
      >{{ t(`perf.rung.${perf.rungLabel}` as MessageKey) }}</span>
    </div>
    <button
      v-if="!perf.benchmark"
      type="button"
      class="opt stats"
      :title="t('perf.benchmarkHint')"
      data-testid="tt-benchmark-start"
      @click="bench.start()"
    >
      {{ t('perf.benchmark') }}
    </button>
    <template v-else>
      <span
        class="progress"
        role="status"
        data-testid="tt-benchmark-progress"
      >{{ t('perf.benchmarkProgress', { stage: perf.benchmark.stage, total: perf.benchmark.total, label: perf.benchmark.label }) }}</span>
      <button
        type="button"
        class="opt stats"
        data-testid="tt-benchmark-cancel"
        @click="bench.cancel()"
      >
        {{ t('perf.benchmarkCancel') }}
      </button>
    </template>
  </div>
</template>

<style scoped>
/* A grid cell under the KPI strip, at the right: beside the bay viewer's corner, never over a HUD region. */
.perf-readout {
  grid-column: 2;
  grid-row: 2;
  align-self: start;
  justify-self: end;
  position: relative;
  z-index: 4;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 0.5rem;
  margin: 0.5rem 0.8rem 0;
  padding: 0.6rem 0.7rem;
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius);
  background: var(--tt-panel);
  box-shadow: var(--tt-shadow);
  color: var(--tt-text);
  font-size: 0.78rem;
}

.readout {
  display: grid;
  grid-template-columns: auto auto;
  gap: 0.2rem 0.9rem;
  font-size: 0.74rem;
}

.k {
  color: var(--tt-text-muted);
}

.v {
  font-family: var(--tt-font-mono);
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  text-align: right;
}

.progress {
  max-width: 15rem;
  color: var(--tt-text-muted);
  font-variant-numeric: tabular-nums;
}

.opt {
  height: 2rem;
  padding: 0 0.7rem;
  border: 1px solid var(--tt-hairline);
  border-radius: var(--tt-radius-sm);
  background: var(--tt-control);
  color: var(--tt-text);
  font-size: 0.76rem;
  font-weight: 500;
}

.opt:hover {
  background: var(--tt-control-hover);
}
</style>
