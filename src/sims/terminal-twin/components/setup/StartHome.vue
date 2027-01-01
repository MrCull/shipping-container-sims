<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import TtIcon from '../ui/TtIcon.vue'
import { t } from '../../i18n/messages'
import { useSetupDraft } from '../../composables/useSetupDraft'
import { useChallengeStore } from '../../store/challengeStore'
import { useCompareStore } from '../../store/compareStore'
import { useLogCompareStore } from '../../store/logCompareStore'
import { useThemeStore } from '../../store/themeStore'
import { useTwinStore } from '../../store/twinStore'
import { loadScenery } from '../../terminals/looks'
import { menuArt } from '../../terminals/pictures'
import { presetCopy, scenarioDisplayName, runLengthOf, runLengthText, scenarioStats } from '../../modules/scenarioPicker'
import {
  DAY_NAMES, DEFAULT_SCENARIO_NAME, placeOf, presetOf, TERMINAL_CATALOGUE, terminalReady, versionOf, versionReady,
  type CatalogueScenario, type CatalogueTerminal, type CatalogueVersion, type DayId,
} from '../../terminals/catalogue'

/**
 * The start screen: the title, the choice of terminal, version (only where there is more than one) and scenario, the size
 * of the chosen run and Start, over a picture of that scenario. What is offered is data (`terminals/catalogue.ts`); a
 * terminal or version without scenarios shows as "Coming soon" and cannot be chosen.
 * Shown by `modals/SetupDialog.vue` until a scenario runs; the settings and the test benches open its tabs. The pictures
 * are stills (`terminals/pictures.ts`), so the menu costs no 3D work, and the slow push-in ends by itself.
 */
defineProps<{
  /** The tabs that need fixing before Start, as plain names; empty when none. */
  toFix: string
}>()
const emit = defineEmits<{ settings: []; benches: []; saves: [] }>()

const d = useSetupDraft()
const store = useTwinStore()
const themes = useThemeStore()
const compare = useCompareStore()
const challenge = useChallengeStore()
const logCompare = useLogCompareStore()

/** Null while a test bench is chosen: benches belong to no terminal. */
const place = computed(() => placeOf(d.name))
/** The day the user asked for: a switch of terminal or version keeps it wherever it exists. */
const wantedDay = ref<DayId | null>(place.value?.scenario.day ?? null)
/** The version last used at each terminal, and the last scenario, to come back to from a test bench. */
const lastVersion = new Map<string, string>()
const lastScenario = ref(DEFAULT_SCENARIO_NAME)
watch(
  place,
  (p) => {
    if (!p) return
    lastVersion.set(p.terminal.id, p.version.id)
    lastScenario.value = p.scenario.preset
  },
  { immediate: true },
)

function pickVersion(version: CatalogueVersion | null): void {
  const preset = version && presetOf(version, wantedDay.value)
  if (preset) d.name = preset
}
const pickTerminal = (terminal: CatalogueTerminal): void => pickVersion(versionOf(terminal, lastVersion.get(terminal.id)))
function pickScenario(scenario: CatalogueScenario): void {
  wantedDay.value = scenario.day
  d.name = scenario.preset
}
/** The picture on a terminal's tile: its first scenario's; none while it is still to come. */
const tileArt = (terminal: CatalogueTerminal): string | null => {
  const preset = versionOf(terminal)?.scenarios[0]?.preset
  return preset ? menuArt(preset).card : null
}
const tagline = (preset: string): string => {
  const copy = presetCopy(preset)
  return copy ? t(copy.tagline) : ''
}
const art = computed(() => menuArt(d.name))

/** Size of the run as it would start, edits included. */
const facts = computed(() => {
  const config = d.draftConfig
  if (!config) return []
  const stats = scenarioStats(config)
  const n = (v: number) => store.fmt.number(v, 0)
  const length = runLengthOf(config)
  return [
    { id: 'vessels', label: t('home.fact.vessels'), value: n(stats.vessels) },
    { id: 'sts', label: t('home.fact.sts'), value: n(stats.sts) },
    { id: 'blocks', label: t('home.fact.blocks'), value: n(stats.blocks) },
    { id: 'length', label: t(length.estimated ? 'home.fact.lengthEstimate' : 'home.fact.length'), value: length.estimated ? t('home.fact.about', { duration: runLengthText(length, store.fmt) }) : runLengthText(length, store.fmt) },
  ]
})

// Once the page is quiet, what the chosen version needs next loads: its other pictures, so that a card fades straight to its
// picture, and its terminal's scenery, so that Start does not wait for it.
let preload = 0
function preloadChosen(): void {
  window.clearTimeout(preload)
  preload = window.setTimeout(() => {
    for (const { preset } of place.value?.version.scenarios ?? []) new Image().src = menuArt(preset).full
    void loadScenery({ name: d.name })
  }, 1200)
}
onMounted(preloadChosen)
watch(() => place.value?.version, preloadChosen)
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

      <template v-if="place">
        <fieldset data-testid="tt-home-terminals">
          <legend>{{ t('home.terminal') }}</legend>
          <div class="tiles">
            <label
              v-for="terminal in TERMINAL_CATALOGUE"
              :key="terminal.id"
              class="tile"
              :class="{ soon: !terminalReady(terminal) }"
              data-testid="tt-terminal-tile"
              :data-terminal="terminal.id"
            >
              <input
                type="radio"
                name="home-terminal"
                :value="terminal.id"
                :checked="terminal.id === place.terminal.id"
                :disabled="!terminalReady(terminal)"
                @change="pickTerminal(terminal)"
              >
              <img
                v-if="tileArt(terminal)"
                :src="tileArt(terminal)!"
                alt=""
                width="480"
                height="270"
              >
              <span
                v-else
                class="no-art"
              >{{ t('home.soon') }}</span>
              <span class="tile-text">
                <span class="tile-name">{{ t(terminal.name) }}</span>
                <span class="tile-place">{{ t(terminal.place) }}</span>
              </span>
            </label>
          </div>
        </fieldset>

        <fieldset
          v-if="place.terminal.versions.length > 1"
          data-testid="tt-home-versions"
        >
          <legend>{{ t('home.version') }}</legend>
          <div class="versions">
            <label
              v-for="version in place.terminal.versions"
              :key="version.id"
              class="version"
              :class="{ soon: !versionReady(version) }"
              :data-version="version.id"
            >
              <input
                type="radio"
                name="home-version"
                :value="version.id"
                :checked="version.id === place.version.id"
                :disabled="!versionReady(version)"
                @change="pickVersion(version)"
              >
              {{ t(version.label) }}
              <span
                v-if="!versionReady(version)"
                class="badge"
              >{{ t('home.soon') }}</span>
            </label>
          </div>
        </fieldset>

        <details
          v-if="place.version.assumed || place.version.simplified"
          class="assumed"
          data-testid="tt-home-assumed"
        >
          <summary>{{ t(place.version.simplified ? 'home.assumedAndSimplified' : 'home.assumed') }}</summary>
          <p
            v-if="place.version.simplified"
            class="part"
          >
            {{ t('home.simplified') }}
          </p>
          <ul v-if="place.version.simplified">
            <li
              v-for="key in place.version.simplified"
              :key="key"
            >
              {{ t(key) }}
            </li>
          </ul>
          <p
            v-if="place.version.simplified"
            class="part"
          >
            {{ t('home.assumed') }}
          </p>
          <ul>
            <li
              v-for="key in place.version.assumed"
              :key="key"
            >
              {{ t(key) }}
            </li>
          </ul>
        </details>

        <fieldset data-testid="tt-home-scenarios">
          <legend>{{ t('home.scenario') }}</legend>
          <div class="cards">
            <label
              v-for="scenario in place.version.scenarios"
              :key="scenario.preset"
              class="card"
              data-testid="tt-preset-card"
              :data-scenario="scenario.preset"
            >
              <input
                type="radio"
                name="home-scenario"
                :value="scenario.preset"
                :checked="scenario.preset === d.name"
                @change="pickScenario(scenario)"
              >
              <img
                :src="menuArt(scenario.preset).card"
                alt=""
                width="480"
                height="270"
              >
              <span class="card-text">
                <span class="card-name">
                  {{ t(DAY_NAMES[scenario.day]) }}
                  <span
                    v-if="d.changed.has(scenario.preset)"
                    class="badge"
                  >{{ t('home.changed') }}</span>
                </span>
                <span class="card-sum">{{ tagline(scenario.preset) }}</span>
              </span>
              <TtIcon
                class="card-check"
                name="check"
              />
            </label>
          </div>
        </fieldset>
      </template>
      <div
        v-else
        class="bench"
      >
        <p data-testid="tt-home-bench">
          {{ t('home.bench', { name: scenarioDisplayName(d.name) }) }}
        </p>
        <button
          type="button"
          data-testid="tt-home-bench-back"
          @click="d.name = lastScenario"
        >
          {{ t('home.benchBack') }}
        </button>
      </div>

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
          v-else-if="d.edited"
          class="note"
          data-testid="tt-home-edited"
        >
          {{ t('home.edited') }}
          <button
            type="button"
            class="undo"
            data-testid="tt-home-undo"
            @click="d.undoEdits()"
          >
            {{ t('home.reset') }}
          </button>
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
          data-testid="tt-home-challenge"
          @click="challenge.open = true"
        >
          <TtIcon name="gauge" /> {{ t('challenge.open') }}
        </button>
        <button
          type="button"
          data-testid="tt-home-compare"
          @click="compare.open = true"
        >
          <TtIcon name="chart" /> {{ t('compare.open') }}
        </button>
        <button
          type="button"
          data-testid="tt-home-log-compare"
          @click="logCompare.open = true"
        >
          <TtIcon name="list" /> {{ t('logs.open') }}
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
          data-testid="tt-home-guide"
          @click="store.setGuideOpen(true)"
        >
          <TtIcon name="book" /> {{ t('guide.open') }}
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

fieldset {
  min-width: 0;
  margin: 0;
  padding: 0;
  border: none;
}

legend {
  margin-bottom: 0.4rem;
  padding: 0;
  color: var(--tt-text-muted);
  font-size: var(--tt-text-sm);
  font-weight: 600;
}

.cards {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

/* Three beside each other; more wrap onto the next line. */
.tiles {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.5rem;
}

.tile {
  position: relative;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--tt-surface-raised);
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius);
  cursor: pointer;
}

.tile img,
.no-art {
  width: 100%;
  height: 4.2rem;
  object-fit: cover;
}

.no-art {
  display: grid;
  place-items: center;
  background: var(--tt-surface-sunken);
  color: var(--tt-text-muted);
  font-size: var(--tt-text-sm);
  font-weight: 600;
}

.tile-text {
  display: flex;
  flex-direction: column;
  padding: 0.4rem 0.6rem 0.5rem;
  line-height: 1.25;
}

.tile-name {
  font-size: var(--tt-text-md);
  font-weight: 650;
}

.tile-place {
  color: var(--tt-text-muted);
  font-size: 0.75rem;
}

.versions {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  gap: 0.2rem;
  padding: 0.2rem;
  background: var(--tt-surface-sunken);
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius);
}

.version {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  min-height: 2.4rem;
  border-radius: var(--tt-radius-sm);
  color: var(--tt-text-muted);
  font-size: var(--tt-text-md);
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
}

.version:has(input:checked) {
  background: var(--tt-surface-raised);
  box-shadow: inset 0 0 0 1px var(--tt-accent);
  color: var(--tt-text);
}

.assumed {
  margin-top: 0.5rem;
  color: var(--tt-text-muted);
  font-size: var(--tt-text-sm);
}

.assumed summary {
  width: fit-content;
  border-radius: var(--tt-radius-sm);
  cursor: pointer;
}

.assumed summary:focus-visible {
  box-shadow: var(--tt-ring);
}

.assumed .part {
  margin: 0.5rem 0 0;
  color: var(--tt-text);
}

.assumed ul {
  display: grid;
  gap: 0.25rem;
  margin: 0.4rem 0 0;
  padding-left: 1.1rem;
  line-height: 1.4;
}

.badge {
  padding: 0.1rem 0.45rem;
  background: var(--tt-warn-bg);
  border-radius: 1rem;
  color: var(--tt-warn);
  font-size: var(--tt-text-xs);
  font-weight: 600;
  letter-spacing: 0;
}

.soon,
.soon input {
  cursor: default;
}

.tile:not(.soon):hover {
  border-color: var(--tt-border-strong);
}

.tile:has(input:checked) {
  border-color: var(--tt-accent);
  box-shadow: 0 0 0 1px var(--tt-accent);
}

.tile:has(input:focus-visible),
.version:has(input:focus-visible) {
  box-shadow: var(--tt-ring);
}

.tile input,
.version input {
  position: absolute;
  inset: 0;
  margin: 0;
  opacity: 0;
  cursor: inherit;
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

.bench button,
.undo {
  padding: 0;
  background: none;
  border: none;
  color: var(--tt-accent);
  font: inherit;
  font-weight: 600;
  text-decoration: underline;
  cursor: pointer;
}

.bench {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0.5rem 1rem;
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

  .kicker,
  .pitch {
    display: none;
  }

  .tile img,
  .no-art {
    height: 3.4rem;
  }

  .card img {
    width: 5.4rem;
    height: 3rem;
  }
}

/* A phone on its side: only the choice and Start. */
@media (max-height: 500px) and (min-width: 561px) {
  .menu {
    gap: 0.6rem;
    padding-bottom: 0;
  }

  .facts,
  .tile img {
    display: none;
  }

  /* no pictures: "Coming soon" goes under the name */
  .tile {
    flex-direction: column-reverse;
    justify-content: flex-end;
  }

  .no-art {
    place-items: start;
    height: auto;
    padding: 0 0.6rem 0.4rem;
    background: none;
    font-size: 0.75rem;
  }

  .tile:has(.no-art) .tile-text {
    padding-bottom: 0;
  }

  .tile:has(.no-art) .tile-place {
    display: none;
  }

  .version {
    min-height: 2rem;
  }

  .cards {
    flex-direction: row;
  }

  .card {
    flex: 1;
    padding: 0.5rem 0 0.5rem 0.8rem;
  }

  .card img,
  .card-sum {
    display: none;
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
    height: 13rem;
  }

  .art img {
    object-position: 60% 40%;
  }

  .art::after {
    background: linear-gradient(180deg, transparent 5rem, var(--tt-bg) 12.8rem);
  }

  .menu {
    justify-content: flex-start;
    gap: 0.9rem;
    width: 100%;
    height: auto;
    min-height: 100%;
    overflow: visible;
    padding: 9.4rem 1.1rem 0;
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

  .pitch {
    display: none;
  }

  .tile img,
  .no-art {
    height: 3.4rem;
  }

  .card img {
    width: 5.2rem;
    height: 3rem;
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
  .pitch {
    display: block;
  }

  .art {
    height: 32rem;
  }

  .art::after {
    background: linear-gradient(180deg, transparent 18rem, var(--tt-bg) 31.5rem);
  }

  .menu {
    width: min(38rem, 100%);
    margin: 0 auto;
    padding-top: 26.5rem;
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
