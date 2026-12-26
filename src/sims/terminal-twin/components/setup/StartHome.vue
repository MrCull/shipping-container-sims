<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue'
import TtIcon from '../ui/TtIcon.vue'
import { t } from '../../i18n/messages'
import { useSetupDraft } from '../../composables/useSetupDraft'
import { useThemeStore } from '../../store/themeStore'
import { useTwinStore } from '../../store/twinStore'
import { allMenuArt, menuArt } from '../../modules/menuArt'
import { pickerModel, scenarioDisplayName, scenarioDurationS, scenarioStats } from '../../modules/scenarioPicker'

/**
 * The start screen: the title, a card per preset, the size of the chosen run and Start, over a picture of that scenario.
 * Shown by `modals/SetupDialog.vue` until a scenario runs; the settings and the test benches open its tabs. The pictures
 * are stills (`modules/menuArt.ts`), so the menu costs no 3D work, and the slow push-in ends by itself.
 */
defineProps<{
  /** The chosen scenario differs from the one shipped (edited in the settings). */
  edited: boolean
  /** The tabs that need fixing before Start, as plain names; empty when none. */
  toFix: string
}>()
const emit = defineEmits<{ settings: []; benches: []; saves: [] }>()

const d = useSetupDraft()
const store = useTwinStore()
const themes = useThemeStore()

const model = computed(() => pickerModel(d.catalogue))
const isBench = computed(() => !model.value.scenarios.some((s) => s.id === d.name))
const art = computed(() => menuArt(d.name))

/** Size of the run as it would start, edits included. */
const facts = computed(() => {
  const config = d.draftConfig
  if (!config) return []
  const stats = scenarioStats(config)
  const n = (v: number) => store.fmt.number(v, 0)
  return [
    { id: 'vessels', label: t('home.fact.vessels'), value: n(stats.vessels) },
    { id: 'sts', label: t('home.fact.sts'), value: n(stats.sts) },
    { id: 'blocks', label: t('home.fact.blocks'), value: n(stats.blocks) },
    { id: 'hours', label: t('home.fact.hours'), value: n(Math.max(1, Math.round(scenarioDurationS(config) / 3600))) },
  ]
})

// The other pictures load once the page is quiet, so choosing a card fades straight to its picture.
let preload = 0
onMounted(() => {
  preload = window.setTimeout(() => {
    for (const { full } of allMenuArt()) new Image().src = full
  }, 1200)
})
onBeforeUnmount(() => window.clearTimeout(preload))
</script>

<template>
  <div
    class="home"
    data-testid="tt-home"
  >
    <div
      class="art"
      aria-hidden="true"
    >
      <Transition name="art">
        <img
          :key="art.full"
          :src="art.full"
          alt=""
          width="1920"
          height="1080"
        >
      </Transition>
    </div>

    <div class="menu">
      <header class="title">
        <p class="kicker">
          <span class="mark"><TtIcon name="logo" /></span>
          {{ t('setup.heroKicker') }}
        </p>
        <h2>{{ t('home.title') }}</h2>
        <p class="pitch">
          {{ t('home.pitch') }}
        </p>
      </header>

      <fieldset class="cards">
        <legend>{{ t('home.choose') }}</legend>
        <label
          v-for="item in model.scenarios"
          :key="item.id"
          class="card"
          data-testid="tt-preset-card"
          :data-scenario="item.id"
        >
          <input
            v-model="d.name"
            type="radio"
            name="home-scenario"
            :value="item.id"
          >
          <img
            :src="menuArt(item.id).card"
            alt=""
            width="480"
            height="270"
          >
          <span class="card-text">
            <span class="card-name">{{ item.name }}</span>
            <span class="card-sum">{{ item.summary }}</span>
          </span>
          <TtIcon
            class="card-check"
            name="check"
          />
        </label>
        <p
          v-if="isBench"
          class="bench"
          data-testid="tt-home-bench"
        >
          {{ t('home.bench', { name: scenarioDisplayName(d.name) }) }}
        </p>
      </fieldset>

      <dl
        class="facts"
        data-testid="tt-home-facts"
      >
        <div
          v-for="fact in facts"
          :key="fact.id"
        >
          <dt>{{ fact.label }}</dt>
          <dd>{{ fact.value }}</dd>
        </div>
      </dl>

      <div class="go">
        <button
          type="submit"
          class="start"
          data-testid="tt-setup-start-button"
          :disabled="store.loading || d.check.errors.length > 0"
        >
          <TtIcon name="play" />
          {{ store.loading ? t('setup.starting') : t('setup.startButton') }}
        </button>
        <p
          v-if="toFix || store.error"
          class="note bad"
          role="alert"
          data-testid="tt-home-problem"
        >
          <TtIcon name="alert" /> {{ toFix ? t('setup.footer.fix', { tabs: toFix }) : store.error }}
        </p>
        <p
          v-else-if="edited"
          class="note"
          data-testid="tt-home-edited"
        >
          {{ t('home.edited') }}
        </p>
      </div>

      <nav
        class="links"
        :aria-label="t('home.more')"
      >
        <button
          type="button"
          data-testid="tt-home-settings"
          @click="emit('settings')"
        >
          <TtIcon name="sliders" /> {{ t('home.settings') }}
        </button>
        <button
          type="button"
          data-testid="tt-home-benches"
          @click="emit('benches')"
        >
          <TtIcon name="target" /> {{ t('home.benches') }}
        </button>
        <button
          type="button"
          data-testid="tt-home-saves"
          @click="emit('saves')"
        >
          <TtIcon name="save" /> {{ t('home.saves') }}
        </button>
        <button
          type="button"
          class="theme"
          :title="themes.theme === 'dark' ? t('theme.toLight') : t('theme.toDark')"
          :aria-label="themes.theme === 'dark' ? t('theme.toLight') : t('theme.toDark')"
          :data-theme="themes.theme"
          data-testid="tt-setup-theme-toggle"
          @click="themes.toggle()"
        >
          <TtIcon :name="themes.theme === 'dark' ? 'moon' : 'sun'" />
        </button>
      </nav>
    </div>
  </div>
</template>

<style scoped>
.home {
  position: absolute;
  inset: 0;
  overflow: hidden;
  color: var(--tt-text);
}

.art {
  position: absolute;
  inset: 0;
  z-index: 0;
  overflow: hidden;
}

.art img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: 70% 40%;
  animation: push-in 16s cubic-bezier(0.2, 0.5, 0.3, 1) both;
}

/* The text side: the skin's panel colour, solid under the text and fading out into the picture. */
.art::after {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 2;
  /* two fades on top of each other: one soft curve, no visible edge */
  background:
    linear-gradient(90deg, var(--tt-panel-strong) 28rem, transparent min(52rem, 80%)),
    linear-gradient(90deg, var(--tt-panel-strong) 20rem, transparent min(44rem, 72%));
}

/* Runs once and stops: nothing is left animating behind an idle menu. */
@keyframes push-in {
  from {
    transform: scale(1.07) translateX(1.2%);
  }
}

/* The new picture fades in over the old one, which stays until it is covered. */
.art-enter-active {
  z-index: 1;
  transition: opacity 0.7s var(--tt-ease);
}

.art-enter-from {
  opacity: 0;
}

.art-leave-active {
  transition: visibility 0s linear 0.7s;
}

.art-leave-to {
  visibility: hidden;
}

.menu {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  /* safe: a window too short for the menu scrolls it from the title down */
  justify-content: safe center;
  gap: 1.35rem;
  box-sizing: border-box;
  width: min(34rem, 100%);
  height: 100%;
  overflow: auto;
  scrollbar-width: none;
  padding: 4rem 2rem 2rem clamp(1.5rem, 4.5vw, 5rem);
}

.title {
  display: flex;
  flex-direction: column;
  gap: 0.7rem;
}

.kicker {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  color: var(--tt-text-muted);
  font-size: var(--tt-text-sm);
  font-weight: 600;
}

.mark {
  flex: none;
  display: grid;
  place-items: center;
  width: 2rem;
  height: 2rem;
  border-radius: 9px;
  background: var(--tt-accent);
  color: var(--tt-on-accent);
  font-size: 1.05rem;
}

h2 {
  font-size: clamp(2.6rem, 4.6vw, 4.25rem);
  font-weight: 800;
  letter-spacing: -0.045em;
  line-height: 0.98;
  white-space: nowrap;
}

.pitch {
  max-width: 26rem;
  color: var(--tt-text-muted);
  font-size: 1.02rem;
  line-height: 1.5;
}

.cards {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: none;
}

/* The title says what the cards are; screen readers get it from here. */
legend {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}

.card {
  position: relative;
  display: flex;
  align-items: center;
  gap: 0.95rem;
  padding: 0.4rem;
  background: var(--tt-surface-raised);
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius);
  cursor: pointer;
  transition:
    border-color 0.15s var(--tt-ease),
    background 0.15s var(--tt-ease);
}

.card:hover {
  border-color: var(--tt-border-strong);
}

.card:has(input:checked) {
  border-color: var(--tt-accent);
  box-shadow: inset 0 0 0 1px var(--tt-accent);
}

.card:has(input:focus-visible) {
  box-shadow: var(--tt-ring);
}

.card input {
  position: absolute;
  inset: 0;
  margin: 0;
  opacity: 0;
  cursor: pointer;
}

.card img {
  flex: none;
  width: 6.6rem;
  height: 3.7rem;
  object-fit: cover;
  border-radius: var(--tt-radius-sm);
}

.card-text {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 0.1rem;
  min-width: 0;
}

.card-name {
  font-size: 1rem;
  font-weight: 650;
  letter-spacing: -0.01em;
}

.card-sum {
  color: var(--tt-text-muted);
  font-size: var(--tt-text-sm);
}

.card-check {
  margin-right: 0.7rem;
  color: var(--tt-accent);
  font-size: 1.15rem;
  stroke-width: 2.6;
  visibility: hidden;
}

.card:has(input:checked) .card-check {
  visibility: visible;
}

.bench {
  padding: 0.7rem 0.9rem;
  background: var(--tt-accent-soft);
  border: 1px solid var(--tt-accent);
  border-radius: var(--tt-radius);
  font-size: var(--tt-text-md);
  font-weight: 600;
}

.facts {
  display: grid;
  grid-template-columns: repeat(4, auto);
  justify-content: space-between;
  gap: 0.75rem;
  margin: 0;
}

.facts div {
  display: flex;
  flex-direction: column-reverse;
}

.facts dd {
  margin: 0;
  font-size: 1.6rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.03em;
  line-height: 1.15;
}

.facts dt {
  color: var(--tt-text-muted);
  font-size: var(--tt-text-sm);
}

.go {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.start {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.6rem;
  height: 3.4rem;
  background: var(--tt-accent);
  border: none;
  border-radius: var(--tt-radius);
  color: var(--tt-on-accent);
  font-size: 1.15rem;
  font-weight: 700;
  transition: background 0.12s var(--tt-ease);
}

.start:hover:not(:disabled) {
  background: var(--tt-accent-hover);
}

.start:disabled {
  opacity: 0.5;
}

.note {
  color: var(--tt-text-muted);
  font-size: var(--tt-text-sm);
}

.note.bad {
  color: var(--tt-danger);
}

.links {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
}

.links button {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  height: 2.4rem;
  padding: 0 0.8rem;
  background: var(--tt-surface-raised);
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius-sm);
  color: var(--tt-text);
  font-size: var(--tt-text-sm);
  font-weight: 550;
  white-space: nowrap;
}

.links button:hover {
  background: var(--tt-surface-hover);
  border-color: var(--tt-border-strong);
}

.links .theme {
  margin-left: auto;
}

/* A big monitor: the menu grows with it. */
@media (min-width: 1700px) and (min-height: 900px) {
  .menu {
    gap: 1.8rem;
    width: 41rem;
  }

  .pitch {
    max-width: 30rem;
    font-size: 1.2rem;
  }

  .card img {
    width: 8.5rem;
    height: 4.8rem;
  }

  .card-name {
    font-size: 1.15rem;
  }

  .card-sum,
  .facts dt,
  .links button {
    font-size: 0.95rem;
  }

  .facts dd {
    font-size: 2rem;
  }

  .art::after {
    background:
      linear-gradient(90deg, var(--tt-panel-strong) 36rem, transparent min(64rem, 80%)),
      linear-gradient(90deg, var(--tt-panel-strong) 26rem, transparent min(54rem, 72%));
  }
}

/* Laptop heights: the same menu, closer together, so Start and the links need no scrolling. */
@media (max-height: 800px) {
  .menu {
    gap: 1rem;
    padding-top: 3.4rem;
    padding-bottom: 1.2rem;
  }

  h2 {
    font-size: clamp(2.4rem, 4vw, 3.4rem);
  }

  .title {
    gap: 0.5rem;
  }
}

/* A phone on its side: only the choice and Start. */
@media (max-height: 500px) and (min-width: 561px) {
  .menu {
    gap: 0.6rem;
    padding-bottom: 0;
  }

  .kicker,
  .pitch,
  .facts {
    display: none;
  }

  .card img {
    width: 4.4rem;
    height: 2.5rem;
  }

  .go {
    position: sticky;
    bottom: 0;
    z-index: 1;
    order: 1;
    padding: 0.5rem 0 0.7rem;
    background: var(--tt-panel-strong);
  }

  .start {
    height: 2.8rem;
  }
}

/* Phone, and a tablet held upright: the picture on top, the menu rising out of it. */
@media (max-width: 560px), (max-width: 1100px) and (orientation: portrait) {
  .home {
    overflow: auto;
  }

  .art {
    height: 17.5rem;
  }

  .art img {
    object-position: 60% 40%;
  }

  .art::after {
    background: linear-gradient(180deg, transparent 8rem, var(--tt-bg) 17rem);
  }

  .menu {
    justify-content: flex-start;
    gap: 1.05rem;
    width: 100%;
    height: auto;
    min-height: 100%;
    overflow: visible;
    padding: 14.2rem 1.1rem 0;
  }

  h2 {
    font-size: clamp(2.6rem, 13vw, 3.6rem);
  }

  .kicker {
    display: none;
  }

  /* Start stays in reach of a thumb while the rest scrolls. */
  .go {
    position: sticky;
    bottom: 0;
    z-index: 1;
    order: 1;
    margin: auto -1.1rem 0;
    padding: 0.7rem 1.1rem max(0.8rem, env(safe-area-inset-bottom));
    background: var(--tt-panel-strong);
    border-top: 1px solid var(--tt-border);
  }

  .card img {
    width: 5.6rem;
    height: 3.3rem;
  }

  .links {
    flex-wrap: nowrap;
  }

  .links button {
    flex: 1 1 auto;
    justify-content: center;
    height: 2.75rem;
    padding: 0 0.5rem;
  }

  .links button:not(.theme) .tt-icon {
    display: none;
  }
}

/* A tablet held upright has room for more picture, and a column that stays readable. */
@media (min-width: 561px) and (max-width: 1100px) and (orientation: portrait) {
  .art {
    height: 32rem;
  }

  .art::after {
    background: linear-gradient(180deg, transparent 18rem, var(--tt-bg) 31.5rem);
  }

  .menu {
    width: min(38rem, 100%);
    margin: 0 auto;
    padding-top: 28rem;
  }

  .go {
    position: static;
    order: 0;
    margin: 0;
    padding: 0;
    background: none;
    border: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .art img {
    animation: none;
  }

  .art-enter-active,
  .art-leave-active {
    transition: none;
  }
}
</style>
