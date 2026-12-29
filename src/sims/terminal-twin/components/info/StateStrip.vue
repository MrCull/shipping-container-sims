<script setup lang="ts">
/** What a machine did over the period in time order, oldest on the left. Standing still is drawn lower than working; no work is a named gap. */
import { computed } from 'vue'
import { minutes } from '../../modules/infoText'
import { t } from '../../i18n/messages'

export interface StripPart {
  /** A `.state-*` of `skin.css`. */
  state: string
  label: string
  fromS: number
  toS: number
  /** It stands waiting: drawn lower, so that it also shows without its colour. */
  waits: boolean
}

const props = defineProps<{ parts: readonly StripPart[]; nowS: number; periodS: number }>()

const percent = (s: number): string => `${(100 * s) / props.periodS}%`
const drawn = computed(() =>
  props.parts.map((p) => {
    const s = p.toS - p.fromS
    return { ...p, left: percent(p.fromS - (props.nowS - props.periodS)), width: percent(s), named: p.state === 'idle' && s > props.periodS / 10, title: t('info.stripPart', { state: p.label, time: minutes(s) }) }
  }),
)
const fullPeriod = computed(() => props.periodS >= 7200)
</script>

<template>
  <div>
    <div
      class="strip"
      role="img"
      :aria-label="t('info.stripLabel')"
      data-testid="tt-info-strip"
    >
      <i
        v-for="p in drawn"
        :key="p.fromS"
        :class="[`state-${p.state}`, { waits: p.waits }]"
        :style="{ left: p.left, width: p.width }"
        :title="p.title"
      ><span v-if="p.named">{{ p.label }}</span></i>
    </div>
    <p class="axis note">
      <span>{{ fullPeriod ? t('info.hoursAgo', { n: 2 }) : t('info.start') }}</span>
      <span v-if="fullPeriod">{{ t('info.hoursAgo', { n: 1 }) }}</span>
      <span>{{ t('info.now') }}</span>
    </p>
  </div>
</template>

<style scoped src="./infoPage.css"></style>
<style scoped>
.strip {
  position: relative;
  height: 2.5rem;
  overflow: hidden;
  border-radius: 6px;
  background: var(--tt-surface-sunken);
}

.strip i {
  position: absolute;
  bottom: 0;
  display: grid;
  height: 100%;
  background: var(--state);
  box-shadow: inset -1px 0 var(--tt-surface-raised);
  place-items: center;
  container-type: size;
}

.strip .waits {
  height: 45%;
}

.strip span {
  padding: 0.1rem 0.5rem;
  border-radius: 99px;
  background: var(--tt-surface-raised);
  color: var(--tt-text-muted);
  font-size: var(--tt-text-sm);
  font-style: normal;
  white-space: nowrap;
}

/* no room for the words: the pointer still tells them */
@container (max-width: 4.5rem) {
  .strip span {
    display: none;
  }
}

.axis {
  display: flex;
  justify-content: space-between;
  margin-top: 0.3rem;
}
</style>
