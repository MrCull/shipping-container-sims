<script setup lang="ts">
import TtIcon from '../ui/TtIcon.vue'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import BoxWaitTrace from './BoxWaitTrace.vue'
import PadChoice from './PadChoice.vue'
import CopyText from '../ui/CopyText.vue'
import { decisionJson } from '../../modules/eventInspector'
import { yardDecisionOf } from '../../modules/yardDecision'
import { eventsInvolving, kindNameKey, type Fact } from '../../modules/entityInspector'
import type { InfoPage } from '../../modules/infoPages'
import { eventMachine, eventWords, statusWords } from '../../modules/plainWords'
import { buildVesselStatus, formatCountdown } from '../../modules/vesselStatus'
import { infoPageDef } from '../info/pages'
import { useInfoStore } from '../../store/infoStore'
import { useTwinStore } from '../../store/twinStore'
import { t, type MessageKey } from '../../i18n/messages'

const store = useTwinStore()
const info = useInfoStore()

const REFRESH_MS = 500
let timer: ReturnType<typeof setInterval> | null = null

const elapsed = (time: number): string => store.fmt.clock(store.choice.startDateTime, time).elapsed

const inspected = computed(() => {
  const e = store.inspectedEvent
  return e ? { ...e, current: e.chain[e.index] } : null
})

const BOX_WAIT_EVENTS: ReadonlySet<string> = new Set(['StsWaitingForBox', 'StsBoxWaitEnded'])
/** The crane that was asked for its last wait, and when it had none. */
const noWait = ref<{ stsId: string; at: number } | null>(null)
watch(() => store.selectedId, () => (noWait.value = null))

/** Opens the event of the crane's latest wait for a box: the breakdown stands with it. */
async function findBoxWait(stsId: string): Promise<void> {
  const at = store.displayTime
  try {
    const wait = await store.craneBoxWait({ stsId })
    if (store.selectedId !== stsId) return
    noWait.value = wait ? null : { stsId, at }
    if (wait) await store.inspectEvent(wait.openedBy.eventId)
  } catch {
    // the scenario was replaced meanwhile
  }
}

const copyDecision = (): string => decisionJson(inspected.value!.current.decision!.resolved!)

const view = computed(() => store.entityView)
/** The page about what is selected: a train's own, the trains for a reach stacker, else the machine's; null where there is none. */
const page = computed<InfoPage | null>(() => {
  if (!view.value || !store.config) return null
  const { kind, id } = view.value
  const to: InfoPage = kind === 'train' ? { page: 'train', id } : kind === 'stacker' ? { page: 'trains' } : { page: 'machine', id }
  return infoPageDef(to, store.config) && to
})

/** The vessel popup content at the displayed sim time (the view fields refresh a few times a second, the countdown ticks with the clock). */
const vessel = computed(() => (view.value?.vesselStatus ? buildVesselStatus(view.value.vesselStatus, store.displayTime) : null))
const clockText = (time: number): string => store.fmt.clock(store.choice.startDateTime, time).time
const opsStartText = computed(() => {
  const v = vessel.value
  if (!v || v.opsStartS === null) return t('vesselStatus.unknown')
  const time = clockText(v.opsStartS)
  return v.opsStartEstimated ? t('vesselStatus.opsStartEstimate', { time }) : t('vesselStatus.opsStartActual', { time })
})

/** What the yard decision being looked at could choose from: worked out for this one event only. */
const yardDecision = computed(() => {
  const d = inspected.value?.current.decision
  if (!d?.yardRequest) return null
  const y = yardDecisionOf(d.yardRequest, d.resolved)
  return {
    ...y,
    count: store.fmt.number(y.positions, 0),
    chosen: y.outcome === null ? null : typeof y.outcome === 'string' ? t(`inspector.yard.${y.outcome}`) : store.locations.owner('yardSlot', y.outcome.slotId, y.size),
  }
})

/** Slot ids in the inspected event's payload, in maritime notation. */
const payloadLocations = computed(() => {
  const e = inspected.value
  return e ? store.locations.scan(e.current.payloadJson, store.containerSizeOf) : []
})

const recent = computed(() => (store.selectedId ? eventsInvolving(store.recentEvents, store.selectedId, 12) : []))

const eventsAbout = computed(() => (view.value ? eventMachine(view.value) : undefined))

/** A ship by her name and id, anything else by its id. */
const selectionId = computed(() => {
  const id = view.value?.id ?? ''
  const name = view.value?.kind === 'vessel' ? store.vesselName(id) : id
  return name === id ? id : t('inspector.nameAndId', { name, id })
})

function factText(f: Fact): string {
  if (f.value === null) return t('inspector.none')
  if (f.owner) return store.locations.owner(f.owner.kind, f.owner.id, f.owner.size)
  if (f.token) return t(`inspector.${f.token}.${f.value}` as MessageKey)
  if (typeof f.value === 'number' && f.unit === 'length') return store.fmt.length(f.value)
  if (typeof f.value === 'number' && f.unit === 'mass') return t('inspector.kg', { n: store.fmt.number(f.value, 0) })
  if (typeof f.value === 'number' && f.unit === 'duration') return store.fmt.duration(f.value)
  if (typeof f.value === 'number' && f.unit === 'time') return t('inspector.seconds', { n: store.fmt.number(f.value, 0) })
  return f.link ? store.vesselName(String(f.value)) : statusWords(String(f.value))
}

/** Hover text of the selected container: its key stored properties (the same facts the list below shows). */
const tooltipText = computed(() => (view.value?.tooltip ?? []).map((f) => `${t(f.label)}: ${factText(f)}`).join('\n') || undefined)

function selectable(kind: string): boolean {
  return kind === 'container' || kind === 'equipment' || kind === 'vessel'
}

onMounted(() => {
  // The entity view follows the engine: refresh a few times a second while something is selected.
  timer = setInterval(() => {
    if (store.inspectorOpen && store.selectedId && !store.busy) void store.refreshEntity()
  }, REFRESH_MS)
})
onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
})
</script>

<template>
  <aside
    class="inspector"
    data-hud-region="rightPanel"
    data-testid="tt-inspector"
  >
    <button
      v-if="!store.inspectorOpen"
      type="button"
      class="tab"
      data-testid="tt-inspector-toggle"
      :title="t('inspector.toggle')"
      :aria-label="t('inspector.toggle')"
      aria-expanded="false"
      @click="store.toggleInspector()"
    >
      {{ t('inspector.title') }}
    </button>
    <section
      v-else
      class="body"
      :aria-label="t('inspector.title')"
    >
      <header class="head">
        <h2>{{ t('inspector.title') }}</h2>
        <button
          type="button"
          class="icon-btn"
          data-testid="tt-inspector-toggle"
          :title="t('inspector.close')"
          :aria-label="t('inspector.close')"
          aria-expanded="true"
          @click="store.toggleInspector()"
        >
          <TtIcon name="next" />
        </button>
      </header>

      <p
        v-if="!inspected && !view"
        class="muted"
      >
        {{ t('inspector.nothing') }}
      </p>

      <section
        v-if="inspected"
        class="block"
        data-testid="tt-event-inspector"
        :aria-label="t('inspector.event')"
      >
        <h3>{{ t('inspector.event') }}</h3>
        <p
          class="heading"
          data-testid="tt-event-heading"
        >
          {{ t('inspector.eventHeading', { id: inspected.current.id, type: inspected.current.type }) }}
        </p>
        <p class="muted">
          {{ t('inspector.eventTime', { time: elapsed(inspected.current.t), seq: inspected.current.seq }) }}
        </p>
        <div
          v-if="inspected.current.subjects.length > 0"
          class="subjects"
        >
          <template
            v-for="s in inspected.current.subjects"
            :key="`${s.kind}:${s.id}`"
          >
            <button
              v-if="selectable(s.kind)"
              type="button"
              class="chip"
              @click="store.select(s.id)"
            >
              {{ s.id }}
            </button>
            <span
              v-else
              class="chip plain"
            >{{ s.id }}</span>
          </template>
        </div>

        <BoxWaitTrace
          v-if="BOX_WAIT_EVENTS.has(inspected.current.type)"
          :event-id="inspected.current.id"
        />

        <template v-if="inspected.current.decision">
          <h3>{{ t('inspector.decision') }}</h3>
          <dl
            class="facts"
            data-testid="tt-decision"
          >
            <dt>{{ t('inspector.decisionPoint') }}</dt>
            <dd>{{ inspected.current.decision.decisionPoint }}</dd>
            <dt>{{ t('inspector.correlation') }}</dt>
            <dd>{{ inspected.current.decision.correlationId }}</dd>
            <template v-if="inspected.current.decision.handler">
              <dt>{{ t('inspector.handler') }}</dt>
              <dd>{{ inspected.current.decision.handler }}</dd>
            </template>
            <template v-if="inspected.current.decision.outcome">
              <dt>{{ t('inspector.outcome') }}</dt>
              <dd>{{ inspected.current.decision.outcome }}</dd>
            </template>
            <template v-if="inspected.current.decision.failure">
              <dt>{{ t('inspector.failure') }}</dt>
              <dd>{{ inspected.current.decision.failure }}: {{ inspected.current.decision.message }}</dd>
            </template>
          </dl>
          <CopyText
            v-if="inspected.current.decision.resolved"
            :key="inspected.current.id"
            :label="t('inspector.copyDecision')"
            :box-label="t('inspector.copyDecision')"
            :text="copyDecision"
            testid="tt-decision-copy"
          />
          <template v-if="yardDecision">
            <h3>{{ t('inspector.yard') }}</h3>
            <dl
              class="facts"
              data-testid="tt-yard-decision"
            >
              <dt>{{ t('inspector.yard.box') }}</dt>
              <dd>{{ t('inspector.yard.boxValue', { id: yardDecision.containerId, size: yardDecision.size }) }}</dd>
              <dt>{{ t('inspector.yard.block') }}</dt>
              <dd>{{ yardDecision.blockId }}</dd>
              <dt>{{ t('inspector.yard.positions') }}</dt>
              <dd data-testid="tt-yard-positions">
                {{ yardDecision.count }}
              </dd>
              <template v-if="yardDecision.chosen !== null">
                <dt>{{ t('inspector.yard.chosen') }}</dt>
                <dd data-testid="tt-yard-chosen">
                  {{ yardDecision.chosen }}
                </dd>
              </template>
            </dl>
            <p class="muted">
              {{ t('inspector.yard.note') }}
            </p>
          </template>
          <p v-if="inspected.current.type === 'DecisionFailed' && inspected.current.decision.decisionPoint === 'wtpPadSelection'">
            {{ t('inspector.pad.failed') }}
          </p>
          <PadChoice
            v-if="inspected.current.decision.padRequest"
            :key="inspected.current.id"
            :request="inspected.current.decision.padRequest"
            :resolved="inspected.current.decision.resolved"
          />
          <template v-if="inspected.current.decision.requestJson">
            <h3>{{ t('inspector.request') }}</h3>
            <pre data-testid="tt-decision-request">{{ inspected.current.decision.requestJson }}</pre>
          </template>
          <template v-if="inspected.current.decision.replyJson">
            <h3>{{ t('inspector.reply') }}</h3>
            <pre data-testid="tt-decision-reply">{{ inspected.current.decision.replyJson }}</pre>
          </template>
        </template>

        <h3>{{ t('inspector.payload') }}</h3>
        <pre data-testid="tt-event-payload">{{ inspected.current.payloadJson }}</pre>
        <template v-if="payloadLocations.length > 0">
          <h3>{{ t('inspector.locations') }}</h3>
          <dl
            class="facts"
            data-testid="tt-event-locations"
          >
            <template
              v-for="l in payloadLocations"
              :key="l.id"
            >
              <dt>{{ l.id }}</dt>
              <dd>{{ l.text }}</dd>
            </template>
          </dl>
        </template>

        <h3>{{ t('inspector.causeChain') }}</h3>
        <p class="muted">
          {{ t('inspector.causeChainHint') }}
        </p>
        <ol
          class="chain"
          data-testid="tt-cause-chain"
        >
          <li
            v-for="(e, i) in inspected.chain"
            :key="e.id"
          >
            <button
              type="button"
              class="chain-row"
              :class="{ current: i === inspected.index }"
              :data-event-id="e.id"
              @click="store.inspectEvent(e.id)"
            >
              <span class="num">#{{ e.id }}</span>
              <span class="type">{{ e.type }}</span>
              <span
                v-if="e.causedBy === null"
                class="root"
              >{{ t('inspector.rootEvent') }}</span>
            </button>
          </li>
        </ol>
      </section>

      <section
        v-if="view && store.selectedId"
        class="block"
        data-testid="tt-entity-inspector"
        :aria-label="t('inspector.selection')"
      >
        <h3>{{ t('inspector.selection') }}</h3>
        <p
          class="heading"
          data-testid="tt-entity-heading"
          :title="tooltipText"
        >
          {{ t('inspector.selectionHeading', { kind: t(kindNameKey(view.kind, view.id)), id: selectionId }) }}
        </p>
        <div class="buttons">
          <button
            type="button"
            class="btn"
            data-testid="tt-follow"
            :aria-pressed="store.following"
            @click="store.toggleFollow()"
          >
            {{ store.following ? t('inspector.unfollow') : t('inspector.follow') }}
          </button>
          <button
            v-if="page"
            type="button"
            class="btn"
            data-testid="tt-open-info"
            @click="info.open(page)"
          >
            {{ t('info.openPage') }}
          </button>
          <button
            v-if="view.kind === 'sts'"
            type="button"
            class="btn"
            data-testid="tt-box-wait-find"
            @click="findBoxWait(view.id)"
          >
            {{ t('inspector.boxWait.find') }}
          </button>
          <button
            v-if="view.kind === 'vessel'"
            type="button"
            class="btn"
            data-testid="tt-open-bay-viewer"
            @click="store.openBayViewer(view.id)"
          >
            {{ t('inspector.openBayViewer') }}
          </button>
          <button
            type="button"
            class="btn"
            @click="store.select(null)"
          >
            {{ t('inspector.deselect') }}
          </button>
        </div>
        <p
          v-if="noWait?.stsId === view.id"
          class="muted"
          role="status"
        >
          {{ t('inspector.boxWait.none', { time: elapsed(noWait.at) }) }}
        </p>
        <section
          v-if="vessel"
          class="vessel-status"
          :data-phase="vessel.phase"
          data-testid="tt-vessel-status"
          :aria-label="t('vesselStatus.heading')"
        >
          <p
            class="phase"
            data-testid="tt-vessel-phase"
          >
            {{ t(`vesselStatus.phase.${vessel.phase}` as MessageKey) }}
          </p>
          <dl class="facts">
            <dt>{{ t('vesselStatus.eta') }}</dt>
            <dd data-testid="tt-vessel-eta">
              {{ vessel.etaS === null ? t('inspector.none') : clockText(vessel.etaS) }}
            </dd>
            <dt>{{ t('vesselStatus.opsStart') }}</dt>
            <dd data-testid="tt-vessel-ops-start">
              {{ opsStartText }}
            </dd>
            <template v-if="vessel.countdownS !== null || vessel.etaCountdownS !== null">
              <dt>{{ t('vesselStatus.countdown') }}</dt>
              <dd data-testid="tt-vessel-countdown">
                {{ formatCountdown(vessel.countdownS ?? vessel.etaCountdownS ?? 0) }}
              </dd>
            </template>
            <dt>{{ t('vesselStatus.moves') }}</dt>
            <dd data-testid="tt-vessel-moves">
              {{ t('vesselStatus.movesValue', { done: vessel.moves.done, remaining: vessel.moves.remaining }) }}
            </dd>
          </dl>
          <div
            v-if="vessel.moves.total > 0"
            class="progress"
            role="progressbar"
            aria-valuemin="0"
            :aria-valuemax="vessel.moves.total"
            :aria-valuenow="vessel.moves.done"
            :aria-label="t('vesselStatus.moves')"
          >
            <span :style="{ width: `${(100 * vessel.moves.done) / vessel.moves.total}%` }" />
          </div>
          <ul
            v-if="vessel.perSts.length > 0"
            class="per-sts"
            data-testid="tt-vessel-sts-moves"
          >
            <li
              v-for="s in vessel.perSts"
              :key="s.id"
            >
              {{ t('vesselStatus.perSts', { id: s.id, done: s.done, remaining: s.remaining }) }}
            </li>
          </ul>
        </section>
        <h3>{{ t('inspector.state') }}</h3>
        <dl class="facts">
          <template
            v-for="f in view.facts"
            :key="f.label"
          >
            <dt>{{ t(f.label) }}</dt>
            <dd>
              <button
                v-if="f.link && f.value !== null"
                type="button"
                class="chip"
                @click="store.select(String(f.value))"
              >
                {{ factText(f) }}
              </button>
              <template v-else>
                {{ factText(f) }}
              </template>
            </dd>
          </template>
        </dl>
        <template v-if="view.kind !== 'container'">
          <h3>{{ t('inspector.job') }}</h3>
          <dl
            v-if="view.job"
            class="facts"
            data-testid="tt-entity-job"
          >
            <template
              v-for="f in view.job"
              :key="f.label"
            >
              <dt>{{ t(f.label) }}</dt>
              <dd>
                <button
                  v-if="f.link && f.value !== null"
                  type="button"
                  class="chip"
                  @click="store.select(String(f.value))"
                >
                  {{ factText(f) }}
                </button>
                <template v-else>
                  {{ factText(f) }}
                </template>
              </dd>
            </template>
          </dl>
          <p
            v-else
            class="muted"
          >
            {{ t('inspector.idle') }}
          </p>
        </template>
        <template v-else>
          <h3>{{ t('inspector.custodyHistory') }}</h3>
          <ol
            class="history"
            data-testid="tt-custody-history"
          >
            <li
              v-for="(c, i) in view.custody"
              :key="i"
              :class="{ current: c.current }"
            >
              {{ t('inspector.custodyRow', { time: elapsed(c.t), owner: store.locations.owner(c.ownerKind, c.ownerId, c.size) }) }}
              <span
                v-if="c.current"
                class="now"
              >{{ t('inspector.custodyNow') }}</span>
              <button
                v-if="c.eventId !== null"
                type="button"
                class="chip"
                @click="store.inspectEvent(c.eventId)"
              >
                #{{ c.eventId }}
              </button>
            </li>
          </ol>
        </template>
        <template v-if="view.kind !== 'container'">
          <h3>{{ t('inspector.recentEvents') }}</h3>
          <p
            v-if="recent.length === 0"
            class="muted"
          >
            {{ t('inspector.noEvents') }}
          </p>
          <ol
            v-else
            class="history"
            data-testid="tt-entity-events"
          >
            <li
              v-for="e in recent"
              :key="e.id"
            >
              <button
                type="button"
                class="chip"
                @click="store.inspectEvent(e.id)"
              >
                #{{ e.id }}
              </button>
              {{ elapsed(e.t) }}
              <span :title="e.type">{{ eventWords(e.type, eventsAbout, e.subjects.equipment) }}</span>
            </li>
          </ol>
        </template>
      </section>
    </section>
  </aside>
</template>

<style scoped>
.inspector {
  /* Side panel region: a full-height grid column, as wide as its tab or its open body. */
  grid-column: 3;
  grid-row: 1 / -1;
  position: relative;
  display: flex;
  min-height: 0;
  z-index: 7;
  pointer-events: none;
  font-size: 0.8rem;
  color: var(--tt-text);
}

.inspector > * {
  pointer-events: auto;
}

.tab {
  align-self: flex-start;
  margin-top: 0.8rem;
  padding: 0.45rem 0.7rem;
  border: 1px solid var(--tt-border);
  border-right: none;
  border-radius: 8px 0 0 8px;
  background: var(--tt-panel);
  color: var(--tt-text);
  font-size: 0.8rem;
}

.tab:hover,
.btn:hover,
.icon-btn:hover,
.chip:hover {
  border-color: var(--tt-accent);
}

.body {
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
  width: 22rem;
  flex: none;
  min-height: 0;
  padding: 0.6rem 0.7rem;
  border-left: 1px solid var(--tt-border);
  background: var(--tt-panel-strong);
  overflow-y: auto;
}

.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

h2 {
  font-size: 0.95rem;
}

h3 {
  margin-top: 0.3rem;
  font-size: 0.72rem;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--tt-text-muted);
}

.block {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  padding-bottom: 0.6rem;
  border-bottom: 1px solid var(--tt-border);
}

.heading {
  font-weight: 600;
  font-size: 0.9rem;
}

.muted {
  color: var(--tt-text-muted);
  font-size: 0.75rem;
}

.buttons,
.subjects {
  display: flex;
  flex-wrap: wrap;
  gap: 0.3rem;
}

.btn,
.icon-btn,
.chip {
  padding: 0.2rem 0.55rem;
  border: 1px solid var(--tt-hairline);
  border-radius: 6px;
  background: var(--tt-control);
  color: var(--tt-text);
  font-size: 0.75rem;
}

.chip {
  font-family: var(--tt-font-mono);
  padding: 0.1rem 0.4rem;
}

.chip.plain {
  color: var(--tt-text-muted);
}

.facts {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 0.15rem 0.7rem;
}

.vessel-status {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  padding: 0.5rem 0.6rem;
  border: 1px solid var(--tt-border);
  border-left: 3px solid var(--tt-accent);
  border-radius: var(--tt-radius-sm);
  background: var(--tt-surface);
}

.vessel-status[data-phase='waiting'],
.vessel-status[data-phase='mooring'],
.vessel-status[data-phase='berthed'] {
  border-left-color: var(--tt-warn);
}

.vessel-status[data-phase='working'] {
  border-left-color: var(--tt-success);
}

.phase {
  font-weight: 600;
  font-size: 0.95rem;
}

.progress {
  height: 0.35rem;
  border-radius: var(--tt-radius-sm);
  background: var(--tt-surface-sunken);
  overflow: hidden;
}

.progress span {
  display: block;
  height: 100%;
  /* the Bay Viewer's progress green (#427: its --bv-in-progress) */
  background: var(--tt-data-active);
}

.per-sts {
  margin: 0;
  padding: 0;
  list-style: none;
  font-family: var(--tt-font-mono);
  color: var(--tt-text-muted);
}

.facts dt {
  color: var(--tt-text-muted);
}

.facts dd {
  font-family: var(--tt-font-mono);
  overflow-wrap: anywhere;
}

pre {
  max-height: 14rem;
  overflow: auto;
  padding: 0.4rem;
  border: 1px solid var(--tt-border);
  border-radius: 6px;
  background: var(--tt-bg);
  font-family: var(--tt-font-mono);
  font-size: 0.7rem;
}

.chain,
.history {
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.chain-row {
  display: flex;
  gap: 0.5rem;
  align-items: baseline;
  width: 100%;
  padding: 0.2rem 0.35rem;
  border: 1px solid transparent;
  border-radius: 4px;
  background: transparent;
  color: var(--tt-text);
  text-align: left;
  font-size: 0.75rem;
}

.chain-row:hover {
  background: var(--tt-surface-hover);
}

.chain-row.current {
  border-color: var(--tt-accent);
}

.num {
  font-family: var(--tt-font-mono);
  color: var(--tt-text-muted);
}

.type {
  font-weight: 600;
}

.root {
  margin-left: auto;
  color: var(--tt-accent);
  font-size: 0.7rem;
  text-transform: uppercase;
}

.history li {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
  align-items: baseline;
  font-family: var(--tt-font-mono);
  font-size: 0.72rem;
}

.history li.current {
  color: var(--tt-accent);
}

.now {
  font-family: var(--tt-font);
  text-transform: uppercase;
  font-size: 0.65rem;
}

/* A finger needs more room than a pointer. */
@media (pointer: coarse) {
  .tab,
  .btn,
  .icon-btn {
    min-width: 2.75rem;
    min-height: 2.5rem;
  }

  .chip {
    min-height: 2rem;
    padding: 0.1rem 0.6rem;
  }
}

/* On a phone the panel is a sheet over the lower part of the view, as wide as the screen. */
@media (max-width: 720px) {
  .inspector {
    position: static;
    z-index: auto; /* a grid item stacks by it even so, and would hold the sheet under the bar */
  }

  .tab {
    position: relative;
    z-index: 7;
  }

  .body {
    position: absolute;
    z-index: 9; /* over the overlay bar, which comes before it; under the windows, which come after */
    inset: auto 0 0;
    width: auto;
    max-height: 55%;
    border-top: 1px solid var(--tt-border-strong);
    border-left: none;
    border-radius: var(--tt-radius) var(--tt-radius) 0 0;
    box-shadow: var(--tt-shadow-lg);
  }

  .head .tt-icon {
    transform: rotate(90deg); /* it closes downwards */
  }
}
</style>
