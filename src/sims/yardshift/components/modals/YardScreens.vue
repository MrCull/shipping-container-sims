<script setup lang="ts">
/**
 * Yardshift screens over the yard (#386): start choice, intro, pause, level picker, result and fail. Content comes
 * from modules/screens.ts; buttons call store actions. Owner round 8: the result (or fail) screen is the only stop
 * between shifts, and its reveal (stars popping in with a chime each, the score counting up, "NEW BEST") is
 * render-only: a tap skips it, reduced motion shows the final state at once.
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { LEVELS, levelByNumber } from '../../modules/levels'
import { failView, introView, pickerRows, resultReveal, resultView } from '../../modules/screens'
import { minRehandlesFor, type Stars } from '../../modules/stars'
import { useYardshiftStore } from '../../store/yardshiftStore'

const store = useYardshiftStore()
const level = computed(() => store.state.level)
const min = computed(() => minRehandlesFor(level.value.number))
const intro = computed(() => introView(level.value, min.value))
const result = computed(() => {
  const next = levelByNumber(level.value.number + 1)
  const preview = next ? { level: next, minRehandles: minRehandlesFor(next.number) } : null
  return resultView(store.state, min.value, LEVELS.length, preview, store.newBest)
})
const fail = computed(() => failView(store.state))
const rows = computed(() => pickerRows(LEVELS, store.progress, store.unlockAll))
const screen = computed(() => {
  if (store.overlay) return store.overlay
  if (store.state.status === 'complete') return 'result'
  if (store.state.status === 'failed') return 'fail'
  return null
})

/** Ms since the result screen opened; `Infinity` once skipped or under reduced motion. */
const revealMs = ref(Infinity)
let revealRaf = 0
const reveal = computed(() => resultReveal(revealMs.value, result.value.stars, store.state.score))

function stopReveal(): void {
  if (revealRaf) cancelAnimationFrame(revealRaf)
  revealRaf = 0
}

function startReveal(): void {
  stopReveal()
  if (store.ui.reducedMotion || typeof requestAnimationFrame === 'undefined') {
    revealMs.value = Infinity
    return
  }
  let t0: number | null = null
  revealMs.value = 0
  const tick = (now: number) => {
    t0 ??= now
    const before = reveal.value.stars
    revealMs.value = now - t0
    // One rising chime per star as it pops in (a skip jumps to the end without them).
    for (let n = before + 1; n <= reveal.value.stars; n++) store.starChime(n as Stars)
    revealRaf = reveal.value.done ? 0 : requestAnimationFrame(tick)
  }
  revealRaf = requestAnimationFrame(tick)
}

/** A tap on the result card skips the reveal to its final state. */
function skipReveal(): void {
  stopReveal()
  revealMs.value = Infinity
}

watch(
  screen,
  (s, before) => {
    if (s === 'result' && before !== 'result') startReveal()
    else if (s !== 'result') stopReveal()
  },
  { immediate: true },
)
onBeforeUnmount(stopReveal)
</script>

<template>
  <div
    v-if="screen"
    class="screen"
    :class="{ sheet: screen === 'start' || screen === 'intro' || screen === 'result' }"
    :data-testid="`ys-screen-${screen}`"
  >
    <div
      class="card"
      @click="screen === 'result' && !reveal.done && skipReveal()"
    >
      <template v-if="screen === 'start' && store.startChoice">
        <h2>{{ store.startChoice.title }}</h2>
        <p>{{ store.startChoice.detail }}</p>
        <div class="buttons">
          <button
            type="button"
            class="primary"
            data-testid="ys-start-over"
            @click="store.startFromOne()"
          >
            {{ store.startChoice.restartLabel }} ›
          </button>
          <button
            type="button"
            data-testid="ys-continue"
            @click="store.continueAt()"
          >
            {{ store.startChoice.continueLabel }}
          </button>
          <button
            type="button"
            data-testid="ys-levels"
            @click="store.openLevels()"
          >
            Levels
          </button>
        </div>
      </template>

      <template v-else-if="screen === 'intro'">
        <h2>{{ intro.title }}</h2>
        <p>{{ intro.objective }}</p>
        <p class="target">
          {{ intro.target }}
        </p>
        <p>{{ intro.shift }}</p>
        <p class="tip">
          {{ intro.tip }}
        </p>
        <div class="buttons">
          <button
            type="button"
            class="primary"
            data-testid="ys-start"
            @click="store.startShift()"
          >
            Start shift ›
          </button>
          <button
            type="button"
            data-testid="ys-levels"
            @click="store.openLevels()"
          >
            Levels
          </button>
        </div>
      </template>

      <template v-else-if="screen === 'pause'">
        <h2>Paused</h2>
        <div class="buttons">
          <button
            type="button"
            class="primary"
            data-testid="ys-resume"
            @click="store.resume()"
          >
            Resume
          </button>
          <button
            type="button"
            @click="store.restart()"
          >
            Restart
          </button>
          <button
            type="button"
            data-testid="ys-levels"
            @click="store.openLevels()"
          >
            Levels
          </button>
        </div>
      </template>

      <template v-else-if="screen === 'levels'">
        <h2>Choose shift</h2>
        <ol class="levels">
          <li
            v-for="row in rows"
            :key="row.number"
          >
            <button
              type="button"
              class="row"
              :disabled="row.locked"
              :data-testid="`ys-level-${row.number}`"
              :data-locked="row.locked"
              @click="store.pickLevel(row.number)"
            >
              <span class="name">{{ row.number }}. {{ row.name }}</span>
              <span class="stars">{{ row.stars }}</span>
              <span class="best">{{ row.best }}</span>
            </button>
          </li>
        </ol>
        <div class="buttons">
          <button
            type="button"
            @click="store.closeLevels()"
          >
            Back
          </button>
        </div>
      </template>

      <template v-else-if="screen === 'result'">
        <h2>{{ result.title }}</h2>
        <p
          class="big-stars"
          data-testid="ys-result-stars"
          :data-stars="result.stars"
          :data-reveal-done="reveal.done"
          :aria-label="`${result.stars} of 3 stars`"
        >
          <span
            v-for="n in 3"
            :key="n"
            class="star"
            :class="{ on: n <= reveal.stars, popped: n <= reveal.stars && !reveal.done }"
            aria-hidden="true"
          >★</span>
        </p>
        <p class="target">
          {{ result.verdict }}
          <span
            v-if="result.newBest && reveal.done"
            class="new-best"
            data-testid="ys-new-best"
          >NEW BEST</span>
        </p>
        <p data-testid="ys-result-rehandles">
          {{ result.rehandles }}
        </p>
        <p>
          <span
            class="score"
            data-testid="ys-result-score"
          >{{ reveal.score }} points</span> · {{ result.combo }}
        </p>
        <p>{{ result.bonuses }} · {{ result.timeEarned }}</p>
        <section
          v-if="result.next"
          class="next"
          data-testid="ys-next-preview"
        >
          <h3>{{ result.next.title }}</h3>
          <p class="target">
            {{ result.next.target }}
          </p>
          <p class="tip">
            {{ result.next.tip }}
          </p>
        </section>
        <div class="buttons">
          <button
            v-if="result.hasNext"
            type="button"
            class="primary"
            data-testid="ys-next"
            @click="store.nextShift()"
          >
            Next shift ›
          </button>
          <button
            type="button"
            data-testid="ys-retry"
            @click="store.restart()"
          >
            Retry
          </button>
          <button
            type="button"
            data-testid="ys-levels"
            @click="store.openLevels()"
          >
            Levels
          </button>
        </div>
      </template>

      <template v-else-if="screen === 'fail'">
        <h2>{{ fail.title }}</h2>
        <p data-testid="ys-fail-reason">
          {{ fail.reason }}
        </p>
        <p>{{ fail.left }}</p>
        <div class="buttons">
          <button
            v-if="fail.canUndo"
            type="button"
            @click="store.undo()"
          >
            Undo last move
          </button>
          <button
            type="button"
            class="primary"
            data-testid="ys-retry"
            @click="store.restart()"
          >
            Try again ›
          </button>
          <button
            type="button"
            data-testid="ys-levels"
            @click="store.openLevels()"
          >
            Levels
          </button>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.screen {
  position: absolute;
  inset: 0;
  z-index: 5;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: var(--ys-scrim-strong);
}
.card {
  width: min(360px, 100%);
  max-height: 100%;
  overflow-y: auto;
  padding: 20px;
  border-radius: 12px;
  background: var(--ys-panel);
  text-align: center;
  box-shadow: 0 8px 30px rgb(0 0 0 / 40%);
}
h2 {
  margin: 0 0 10px;
  color: var(--ys-gold);
  letter-spacing: 0.06em;
}
p {
  margin: 4px 0;
}
.target {
  font-weight: 700;
}
.tip {
  margin-top: 10px;
  font-style: italic;
  opacity: 0.85;
}
.big-stars {
  font-size: 2rem;
  color: var(--ys-gold);
}
.star {
  display: inline-block;
  color: var(--ys-line);
}
.star.on {
  color: var(--ys-gold);
}
.star.popped {
  animation: star-pop 0.32s cubic-bezier(0.3, 1.6, 0.5, 1) both;
}
@keyframes star-pop {
  from {
    transform: scale(0.2);
  }
  to {
    transform: scale(1);
  }
}
.new-best {
  display: inline-block;
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--ys-gold);
  color: var(--ys-panel);
  font-size: 0.75rem;
  letter-spacing: 0.06em;
  animation: star-pop 0.32s cubic-bezier(0.3, 1.6, 0.5, 1) both;
}
.score {
  font-variant-numeric: tabular-nums;
}
.next {
  margin-top: 12px;
  padding-top: 10px;
  border-top: 1px solid var(--ys-line);
}
.next h3 {
  margin: 0 0 4px;
  font-size: 1rem;
}
.next .tip {
  margin-top: 4px;
}
/*
 * Round 9 B5: intro, start choice and result are a bottom sheet over the hint and control bands, so the yard they
 * talk about stays in view. A compact card fits `--ys-sheet-room` (set by the game: the bands plus the stack labels)
 * where it can; the scrim darkens only the bands under it.
 */
.screen.sheet {
  align-items: flex-end;
  padding: 0 8px max(8px, env(safe-area-inset-bottom));
  background: linear-gradient(
    to bottom,
    transparent calc(100% - var(--ys-sheet-room, 40%)),
    var(--ys-scrim-strong) calc(100% - var(--ys-sheet-room, 40%))
  );
}
.sheet .card {
  width: min(440px, 100%);
  min-height: calc(var(--ys-sheet-room, 0px) - 8px);
  padding: 8px 14px 8px;
  border-radius: 16px 16px 12px 12px;
  border-top: 3px solid var(--ys-gold);
  line-height: 1.3;
  font-size: 0.92rem;
}
.sheet h2 {
  margin-bottom: 4px;
  font-size: 1.2rem;
}
.sheet p {
  margin: 2px 0;
}
/* Short facts share a line in the sheet (the tip keeps its own). */
.sheet .card > p:not(.tip) {
  display: inline-block;
  margin: 1px 6px;
}
.sheet .tip {
  margin-top: 4px;
}
.sheet .big-stars {
  font-size: 1.6rem;
  line-height: 1.1;
}
.sheet .next {
  margin-top: 6px;
  padding-top: 6px;
}
.sheet .buttons {
  margin-top: 6px;
}
.sheet button {
  padding: 8px 16px;
}
.sheet h2 {
  margin-bottom: 2px;
}
@media (prefers-reduced-motion: reduce) {
  .star.popped,
  .new-best {
    animation: none;
  }
}
.buttons {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  margin-top: 14px;
}
button {
  padding: 10px 16px;
  border: 1px solid var(--ys-line);
  border-radius: 8px;
  background: var(--ys-panel-raised);
  color: var(--color-text);
  font-weight: 700;
  cursor: pointer;
}
button.primary {
  border-color: var(--ys-selected);
  background: var(--ys-selected);
  color: var(--ys-panel);
}
.levels {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 4px;
}
.row {
  width: 100%;
  display: grid;
  grid-template-columns: 1fr auto auto;
  gap: 8px;
  padding: 8px 10px;
  text-align: left;
  font-weight: 600;
}
.row:disabled {
  opacity: 0.45;
  cursor: default;
}
.row .stars {
  color: var(--ys-gold);
}
.row .best {
  font-size: 0.8rem;
  opacity: 0.8;
}
</style>
