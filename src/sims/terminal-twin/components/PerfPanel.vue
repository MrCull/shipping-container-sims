<script setup lang="ts">
import { QUALITY_SETTINGS } from '../modules/quality'
import { usePerfStore } from '../store/perfStore'
import { t, type MessageKey } from '../i18n/messages'

const perf = usePerfStore()
</script>

<template>
  <div
    class="perf"
    role="group"
    :aria-label="t('perf.group')"
    data-testid="tt-perf-panel"
  >
    <div class="row">
      <span class="label">{{ t('perf.quality') }}</span>
      <div
        class="seg"
        role="radiogroup"
        :aria-label="t('perf.quality')"
        :title="t('perf.qualityHint')"
      >
        <button
          v-for="s in QUALITY_SETTINGS"
          :key="s"
          type="button"
          role="radio"
          class="opt"
          :class="{ on: perf.setting === s }"
          :aria-checked="perf.setting === s"
          :data-testid="`tt-quality-${s}`"
          @click="perf.setSetting(s)"
        >
          {{ t(`perf.quality.${s}` as MessageKey) }}
        </button>
      </div>
      <button
        type="button"
        class="opt stats"
        :class="{ on: perf.overlayVisible }"
        :aria-pressed="perf.overlayVisible"
        :title="t('perf.statsHint')"
        data-testid="tt-perf-toggle"
        @click="perf.toggleOverlay()"
      >
        {{ t('perf.stats') }}
      </button>
    </div>
  </div>
</template>

<style scoped>
/* Graphics settings: part of the top bar's display menu. */
.perf {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.35rem 0.5rem;
  font-size: 0.78rem;
  color: var(--tt-text);
}

.row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem;
  max-width: 100%;
}

.label {
  color: var(--tt-text-faint);
  font-size: var(--tt-text-xs);
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

.seg {
  display: inline-flex;
  gap: 1px;
  padding: 2px;
  background: var(--tt-surface-sunken);
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius-sm);
}

.opt {
  display: inline-flex;
  align-items: center;
  height: 1.7rem;
  padding: 0 0.55rem;
  border: 1px solid transparent;
  border-radius: 5px;
  background: transparent;
  color: var(--tt-text-muted);
  font-size: 0.76rem;
  font-weight: 500;
  transition:
    background 0.12s var(--tt-ease),
    color 0.12s var(--tt-ease);
}

.opt:hover {
  background: var(--tt-control-hover);
  color: var(--tt-text);
}

.opt.stats {
  height: 2rem;
  background: var(--tt-control);
  border-color: var(--tt-hairline);
  border-radius: var(--tt-radius-sm);
  color: var(--tt-text);
}

.opt.on {
  border-color: var(--tt-accent-line);
  background: var(--tt-accent-soft);
  color: var(--tt-text);
}

/* State by shape as well as colour. */
.opt.on::before {
  --tt-mark: var(--tt-glyph-check);
  content: '';
  display: inline-block;
  width: 0.9em;
  height: 0.9em;
  margin-right: 0.3em;
  vertical-align: -0.12em;
  color: var(--tt-accent);
  background: currentColor;
  -webkit-mask: var(--tt-mark) center / contain no-repeat;
  mask: var(--tt-mark) center / contain no-repeat;
}
</style>
