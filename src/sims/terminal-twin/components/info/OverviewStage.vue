<script setup lang="ts">
/** One stage of the way of a box: a figure, a short line, and for machines their time split. The whole card opens its page, or with `jump` asks to show its list further down. */
import { computed } from 'vue'
import InfoLink from './InfoLink.vue'
import StateBar, { type BarState } from './StateBar.vue'
import type { InfoTarget } from '../../modules/infoPages'
import { shareOf } from '../../modules/infoPeriod'

/** States with less than this share (%) are left out of the key; the bar's own tooltip still names them. */
const KEY_FROM = 3

const props = defineProps<{ title: string; to?: InfoTarget; jump?: boolean; main: string; note: string; states?: readonly BarState[]; period: string }>()
defineEmits<{ jump: [] }>()
const key = computed(() => (props.states ?? []).filter((s) => shareOf(props.states!, s.id) >= KEY_FROM).map((s) => s.id))
</script>

<template>
  <section
    class="card stage"
    :class="{ opens: to || jump }"
  >
    <h3>
      <InfoLink
        v-if="to"
        :to="to"
      >
        {{ title }}
      </InfoLink>
      <button
        v-else-if="jump"
        type="button"
        class="link"
        @click="$emit('jump')"
      >
        {{ title }}
      </button>
      <template v-else>
        {{ title }}
      </template>
    </h3>
    <strong>{{ main }}</strong>
    <p class="note">
      {{ note }}
    </p>
    <div
      v-if="states"
      class="spent-bar"
    >
      <p class="note period">
        {{ period }}
      </p>
      <StateBar
        :states="states"
        legend="shares"
        :named="key"
        slim
      />
    </div>
  </section>
</template>

<style scoped src="./infoPage.css"></style>
<style scoped>
.stage {
  position: relative;
  padding: 0.8rem 0.9rem;
}

h3 {
  margin: 0;
}

/* the whole card is the link */
.opens h3 :is(.link, :deep(.link))::after {
  position: absolute;
  inset: 0;
  border-radius: var(--tt-radius);
  content: '';
}

.opens:hover {
  border-color: var(--tt-accent-line);
}

strong {
  display: block;
  margin: 0.15rem 0 0.2rem;
  font-size: 1.3rem;
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.2;
}

.spent-bar {
  margin-top: 0.7rem;
}

.period {
  margin-bottom: 0.25rem;
}

.period::first-letter {
  text-transform: uppercase;
}

/* side by side, an arrow leads from each stage to the next */
@container info (min-width: 62rem) {
  .stage + .stage::before {
    position: absolute;
    top: 50%;
    left: calc(-0.55rem - 1px);
    border: 0.35rem solid transparent;
    border-left-color: var(--tt-text-muted);
    content: '';
    transform: translate(-0.12rem, -50%);
  }
}
</style>
