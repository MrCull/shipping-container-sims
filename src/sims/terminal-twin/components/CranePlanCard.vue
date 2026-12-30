<script setup lang="ts">
/**
 * The card over one crane's bays in the Crane plan view: how late it runs against its first plan, its speed against what
 * the plan needs from here, and the share of its time it stood waiting, by cause. Shares, never summed hours: the
 * cranes work side by side, so their lost hours add up to more than the ship is late. A container query drops the
 * detail when the crane has only a slim band.
 */
import { computed } from 'vue'
import { neededPerHour, type CraneSummary } from '../modules/craneWork'
import { isLate, type CraneSlip } from '../modules/cranePlanView'
import { slipText } from '../modules/cranePlanText'
import { useTwinStore } from '../store/twinStore'
import { t } from '../i18n/messages'

const props = defineProps<{ slip: CraneSlip; summary: CraneSummary | null; left: number; nowS: number; due: string; end: string }>()
const store = useTwinStore()

const pct = (share: number): string => `${store.fmt.number(100 * share, 0)}%`
const finished = computed(() => props.left === 0 && props.slip.endS <= props.nowS)
const need = computed(() => neededPerHour(props.left, props.nowS, props.slip.dueS))
const slow = computed(() => !finished.value && (need.value === null || (props.summary?.boxesPerHour ?? 0) < need.value * 0.95))
const top = computed(() => Math.max(1, need.value ?? 0, ...(props.summary?.pace ?? [])))
</script>

<template>
  <div class="card">
    <p class="slip">
      <strong :class="{ late: isLate(slip.slipS) }">{{ slipText(slip.slipS, 'card') }}</strong>
    </p>
    <p class="due">
      {{ t(finished ? 'cranePlan.card.ended' : 'cranePlan.card.due', { due, end }) }}
    </p>
    <p
      v-if="!summary"
      class="wide"
    >
      {{ t('cranePlan.card.notStarted') }}
    </p>
    <template v-else>
      <p class="speed wide">
        <span><b :class="{ late: slow }">{{ store.fmt.number(summary.boxesPerHour, 0) }}</b> <span class="long">{{ t('cranePlan.card.pace') }}</span><span class="short">{{ t('cranePlan.card.paceShort') }}</span></span>
        <span
          v-if="need !== null"
          class="need"
          :title="t('cranePlan.card.needTip', { n: store.fmt.number(need, 0) })"
        >{{ t('cranePlan.card.need', { n: store.fmt.number(need, 0) }) }}</span>
        <span
          v-else-if="!finished"
          class="need"
          :title="t('cranePlan.card.lostTip')"
        >{{ t('cranePlan.card.lost') }}</span>
      </p>
      <div
        class="pace wide"
        :title="t('cranePlan.card.paceTip')"
      >
        <span
          v-for="(p, i) in summary.pace"
          :key="i"
          :class="{ under: need !== null && p < need }"
          :style="{ height: `${(100 * p) / top}%` }"
        />
        <i
          v-if="need !== null"
          :style="{ bottom: `${(100 * need) / top}%` }"
        />
      </div>
      <p class="waiting">
        <b>{{ pct(summary.waitShare) }}</b> <span class="long">{{ t('cranePlan.card.waiting') }}</span><span class="short">{{ t('cranePlan.card.waitingShort') }}</span>
      </p>
      <div
        class="waits"
        :title="t('cranePlan.card.waitingTip')"
      >
        <span
          v-for="k in summary.kinds"
          :key="k.kind"
          :class="`wait-${k.kind}`"
          :style="{ width: `${100 * k.share}%` }"
        />
      </div>
      <p class="why wide">
        <span
          v-for="k in summary.kinds.filter((x) => x.share >= 0.005).slice(0, 2)"
          :key="k.kind"
          :title="t(`cranePlan.waitTip.${k.kind}`)"
        ><b>{{ pct(k.share) }}</b> {{ t(`cranePlan.waitShort.${k.kind}`) }}</span>
      </p>
    </template>
  </div>
</template>

<style scoped>
.card {
  position: absolute;
  top: 0;
  box-sizing: border-box;
  height: var(--card);
  padding: 0.4rem 0.6rem 0;
  overflow: hidden;
  container-type: inline-size;
  background: var(--tt-surface-raised);
  border: 1px solid var(--tt-border);
  border-bottom: 0;
  border-radius: var(--tt-radius) var(--tt-radius) 0 0;
  color: var(--tt-text-muted);
  font-variant-numeric: tabular-nums;
}

p {
  margin: 0;
  overflow: hidden;
  white-space: nowrap;
}

b {
  color: var(--tt-text);
}

.slip strong {
  color: var(--tt-text);
  font-size: 1.4rem;
  letter-spacing: -0.03em;
  line-height: 1.2;
}

.slip strong.late,
.speed b.late {
  color: var(--tt-danger);
}

.due {
  margin-bottom: 0.35rem;
  padding-bottom: 0.3rem;
  border-bottom: 1px solid var(--tt-border);
  text-overflow: ellipsis;
}

.speed {
  display: flex;
  justify-content: space-between;
  gap: 0.5rem;
}

.speed b,
.waiting b {
  font-size: 1.05rem;
}

.pace {
  position: relative;
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: 2.2rem;
  margin: 0.3rem 0;
}

.pace span {
  flex: 1;
  min-height: 2px;
  background: var(--tt-crane);
  border-radius: 2px 2px 0 0;
}

.pace span.under {
  opacity: 0.5;
}

.pace i {
  position: absolute;
  left: 0;
  right: 0;
  border-top: 2px dashed var(--tt-text);
}

/* The crane's whole time; what is left bare is time it worked. */
.waits {
  display: flex;
  height: 0.5rem;
  margin: 0.15rem 0 0.25rem;
  overflow: hidden;
  background: var(--tt-border);
  border-radius: 3px;
}

.short {
  display: none;
}

.waits span {
  background: var(--wait);
}

.why {
  display: flex;
  gap: 0.8rem;
  font-size: var(--tt-text-xs);
}

@container (max-width: 12.5rem) {
  .slip strong {
    font-size: 1.05rem;
  }

  .short {
    display: inline;
  }

  .why {
    white-space: normal;
  }

  .long,
  .need,
  .due,
  .why span + span {
    display: none;
  }
}

@container (max-width: 7.5rem) {
  .slip strong {
    font-size: 0.95rem;
  }
}

/* four bays between the funnel and the stern */
@container (max-width: 4.8rem) {
  p {
    font-size: 0.72rem;
  }

  .speed b,
  .waiting b {
    font-size: 0.95rem;
  }

  .slip strong {
    font-size: 0.85rem;
  }
}

@container (max-width: 3.6rem) {
  .wide,
  .short {
    display: none;
  }

  .slip {
    white-space: normal;
  }
}

@media (max-height: 800px) {
  .pace {
    display: none;
  }
}
</style>
