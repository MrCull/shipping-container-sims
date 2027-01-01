<script setup lang="ts">
/** Where the box was while a quay crane waited for it (#654): for the wait that the inspected event opens or ends, read when that event is opened and again while the wait goes on. */
import { computed, onBeforeUnmount, shallowRef, watch } from 'vue'
import type { BoxWaitSpan, CraneBoxWait } from '../../modules/craneBoxWait'
import { useTwinStore } from '../../store/twinStore'
import { t } from '../../i18n/messages'

const props = defineProps<{ eventId: number }>()
const store = useTwinStore()
const wait = shallowRef<CraneBoxWait | null>(null)

const REFRESH_MS = 500
let reads = 0
async function read(): Promise<void> {
  const mine = ++reads
  try {
    const found = await store.craneBoxWait({ eventId: props.eventId })
    if (mine === reads) wait.value = found
  } catch {
    // the scenario was replaced meanwhile, which closes the event too
  }
}
watch(() => props.eventId, () => {
  wait.value = null
  void read()
}, { immediate: true })
const timer = setInterval(() => {
  // one that is over changes no more: going back in time closes the event
  if (wait.value?.open && !store.busy) void read()
}, REFRESH_MS)
onBeforeUnmount(() => {
  clearInterval(timer)
  reads++
})

const MACHINES: ReadonlySet<string> = new Set(['asc', 'shc', 'sts'])
const since = (s: number): string => store.fmt.clock(store.choice.startDateTime, s).elapsed
const size = computed(() => (wait.value ? store.containerSizeOf(wait.value.containerId) : undefined))
const machine = (s: BoxWaitSpan): string | null => (s.at && MACHINES.has(s.at.kind) ? s.at.id : null)
/** A stack in maritime notation, a pad or a place on the quay by its id. */
function spot({ at }: BoxWaitSpan): string | null {
  return at && (at.kind === 'yardSlot' ? store.locations.owner(at.kind, at.id, size.value) : at.id)
}
</script>

<template>
  <section
    v-if="wait"
    class="trace"
    data-testid="tt-box-wait"
    :aria-label="t('inspector.boxWait')"
  >
    <h3>{{ t('inspector.boxWait') }}</h3>
    <p data-testid="tt-box-wait-sum">
      {{ t(wait.open ? 'inspector.boxWait.open' : 'inspector.boxWait.over', { crane: wait.stsId, box: wait.containerId, time: store.fmt.duration(wait.toS - wait.fromS) }) }}
    </p>
    <div class="links">
      <button
        v-for="id in [wait.stsId, wait.containerId]"
        :key="id"
        type="button"
        class="chip"
        @click="store.select(id)"
      >
        {{ id }}
      </button>
    </div>
    <ol>
      <li
        v-for="s in wait.spans"
        :key="s.fromS"
        :data-place="s.place"
      >
        <span class="from">{{ since(s.fromS) }}</span>
        <span class="place">{{ t(`inspector.boxWait.place.${s.place}`) }}</span>
        <span class="time">{{ store.fmt.duration(s.toS - s.fromS) }}</span>
        <span class="links">
          <button
            v-if="machine(s)"
            type="button"
            class="chip"
            @click="store.select(machine(s))"
          >
            {{ machine(s) }}
          </button>
          <span v-else-if="spot(s)">{{ spot(s) }}</span>
          <button
            v-if="s.eventId !== null"
            type="button"
            class="chip"
            @click="store.inspectEvent(s.eventId)"
          >
            #{{ s.eventId }}
          </button>
        </span>
      </li>
    </ol>
    <p
      v-for="m in wait.misfits"
      :key="m.eventId"
      class="links"
      data-testid="tt-box-wait-misfit"
    >
      {{ t('inspector.boxWait.misfit', { type: m.type }) }}
      <button
        type="button"
        class="chip"
        @click="store.inspectEvent(m.eventId)"
      >
        #{{ m.eventId }}
      </button>
    </p>
    <p v-if="wait.countedS !== null">
      {{ t('inspector.boxWait.counted', { time: store.fmt.duration(wait.countedS) }) }}
    </p>
    <p class="muted">
      {{ t('inspector.boxWait.note') }}
    </p>
  </section>
</template>

<style scoped>
.trace {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  font-size: 0.78rem;
}

h3 {
  margin-top: 0.3rem;
  font-size: 0.72rem;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--tt-text-muted);
}

ol {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  list-style: none;
}

li {
  display: grid;
  grid-template-columns: auto 1fr auto;
  gap: 0.1rem 0.6rem;
  padding: 0.3rem 0.5rem;
  border-left: 3px solid var(--tt-accent);
  background: var(--tt-control);
}

/* it stands or is out of reach, rather than on its way */
li[data-place='yard'],
li[data-place='pad'],
li[data-place='quay'],
li[data-place='outside'] {
  border-left-color: var(--tt-border-strong);
}

li[data-place='unknown'] {
  border-left-style: dashed;
  border-left-color: var(--tt-text-muted);
}

li .links {
  grid-column: 2 / -1;
}

.from,
.time {
  font-family: var(--tt-font-mono);
  font-size: 0.72rem;
}

.links {
  display: flex;
  flex-wrap: wrap;
  gap: 0.3rem;
  align-items: baseline;
}

.chip {
  padding: 0.1rem 0.4rem;
  border: 1px solid var(--tt-hairline);
  border-radius: 6px;
  background: var(--tt-control);
  color: var(--tt-text);
  font-family: var(--tt-font-mono);
  font-size: 0.75rem;
}

.chip:hover {
  border-color: var(--tt-accent);
}

.muted {
  color: var(--tt-text-muted);
  font-size: 0.75rem;
}
</style>
