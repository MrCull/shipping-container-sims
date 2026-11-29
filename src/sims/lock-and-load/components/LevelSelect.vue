<script setup lang="ts">
/**
 * The level select (LL9): chapter 1 as the ship from above, one bay per level. Finished bays stay loaded with the
 * bay as the level left it and show the medal; the next level is highlighted; locked and coming-soon bays cannot
 * be played. Everything shown comes from `presentLevelSelect`; this component only draws it and emits the choice.
 */
import type { LevelSelectView } from '../modules/levelSelect'
import { S } from '../modules/strings'

defineProps<{ view: LevelSelectView }>()
const emit = defineEmits<{ play: [n: number] }>()

const BOX_CLASSES = ['a', 'b', 'c', 'd']
function boxClass(row: number, height: number): string {
  return `box-${BOX_CLASSES[(row + height) % BOX_CLASSES.length]}`
}
</script>

<template>
  <div
    class="ll-select"
    data-testid="ll-level-select"
  >
    <header class="head">
      <div class="title">
        {{ view.chapter }}<small>{{ view.subtitle }}</small>
      </div>
      <div
        class="coins"
        data-testid="ll-select-coins"
        :aria-label="S.coinsLabel"
      >
        <i class="coin" />{{ view.coins }}
      </div>
    </header>
    <div class="ship">
      <div
        class="bow"
        aria-hidden="true"
      />
      <div
        v-for="bay in view.bays"
        :key="bay.n"
        class="row"
      >
        <button
          type="button"
          class="bay"
          :class="[bay.status, { cur: bay.highlight }]"
          :disabled="!bay.playable"
          :aria-label="`${bay.n} ${bay.name}`"
          :data-testid="`ll-bay-${bay.n}`"
          @click="emit('play', bay.n)"
        >
          <span
            v-for="(h, row) in bay.cells"
            :key="row"
            class="cell"
            :class="h > 0 ? ['box', boxClass(row, h)] : 'hatch'"
          />
        </button>
        <button
          type="button"
          class="chip"
          :class="[bay.status, { cur: bay.highlight }]"
          :disabled="!bay.playable"
          :data-testid="`ll-chip-${bay.n}`"
          @click="emit('play', bay.n)"
        >
          <span class="n">{{ bay.n }}</span>
          <span class="lines">
            <span class="name">{{ bay.name }}</span>
            <span
              v-if="bay.stars"
              class="stars"
              :class="bay.medal ?? ''"
            >{{ '★'.repeat(bay.stars) }}<span class="dim">{{ '★'.repeat(4 - bay.stars) }}</span></span>
            <span
              v-else
              class="state"
            >
              <svg
                v-if="!bay.playable"
                viewBox="0 0 16 16"
                class="lock"
                aria-hidden="true"
              ><rect
                x="3"
                y="7"
                width="10"
                height="8"
                rx="1.5"
              /><path
                d="M5 7V5a3 3 0 0 1 6 0v2"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
              /></svg>{{ bay.label }}
            </span>
          </span>
        </button>
      </div>
      <div
        class="stern"
        aria-hidden="true"
      />
    </div>
    <footer class="foot">
      <button
        type="button"
        class="gbtn"
        disabled
        :title="S.selectSettingsSoon"
        data-testid="ll-select-settings"
      >
        {{ S.selectSettings }}
      </button>
    </footer>
  </div>
</template>

<style scoped>
.ll-select {
  position: absolute;
  inset: 0;
  z-index: 20;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  justify-content: center;
  padding: 14px 16px;
  overflow-y: auto;
  background: linear-gradient(180deg, var(--ll-sea), var(--ll-sea-deep));
  color: var(--ll-ink);
}
.head {
  width: 100%;
  max-width: 460px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
}
.title {
  background: var(--ll-pill);
  border-radius: 14px;
  padding: 6px 14px;
  font-size: 20px;
  font-weight: 800;
  box-shadow: 0 2px 8px var(--ll-shadow);
}
.title small {
  display: block;
  font-size: 12px;
  font-weight: 600;
  color: var(--ll-muted);
}
.coins {
  display: flex;
  align-items: center;
  gap: 6px;
  background: var(--ll-pill);
  border-radius: 999px;
  padding: 6px 14px;
  font-weight: 800;
  box-shadow: 0 2px 8px var(--ll-shadow);
}
.coin {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--ll-coin);
  box-shadow: inset 0 0 0 2px var(--ll-coin-edge);
}
.ship {
  --hull-w: min(40vw, 180px);
  width: 100%;
  max-width: 460px;
  display: flex;
  flex-direction: column;
}
.bow,
.stern {
  width: var(--hull-w);
  background: var(--ll-ship-hull);
}
.bow {
  height: 64px;
  clip-path: polygon(50% 0, 88% 45%, 100% 100%, 0 100%, 12% 45%);
}
.stern {
  height: 26px;
  border-radius: 0 0 22px 22px;
}
.row {
  display: flex;
  align-items: stretch;
  gap: 10px;
}
.row .chip {
  align-self: center;
  margin: 3px 0;
}
.bay {
  width: var(--hull-w);
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  align-content: center;
  gap: 3px;
  padding: 6px 10px;
  border-top: 0;
  border-bottom: 3px solid var(--ll-hatch);
  border-left: 8px solid var(--ll-ship-hull);
  border-right: 8px solid var(--ll-ship-hull);
  background: var(--ll-deck);
  cursor: pointer;
}
.bay:disabled {
  cursor: default;
}
.bay.cur {
  outline: 3px solid var(--ll-white);
  outline-offset: -3px;
  animation: glow 1.6s ease-in-out infinite;
}
.cell {
  height: 30px;
  border-radius: 3px;
}
.cell.hatch {
  background: var(--ll-hatch);
}
.cell.box {
  box-shadow: inset 0 -4px 0 rgba(0, 0, 0, 0.18);
}
.box-a {
  background: var(--ll-box-a);
}
.box-b {
  background: var(--ll-box-b);
}
.box-c {
  background: var(--ll-box-c);
}
.box-d {
  background: var(--ll-box-d);
}
.chip {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  border: 0;
  border-radius: 999px;
  padding: 7px 12px 7px 7px;
  background: var(--ll-pill);
  color: var(--ll-ink);
  font: inherit;
  font-weight: 700;
  font-size: 14px;
  text-align: left;
  box-shadow: 0 2px 8px var(--ll-shadow);
  cursor: pointer;
}
.chip:disabled {
  cursor: default;
  background: var(--ll-pill-dark);
  color: var(--ll-white);
}
.chip.cur {
  background: var(--ll-go);
  color: var(--ll-white);
}
.chip .n {
  flex: none;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--ll-badge);
  color: var(--ll-ink);
  font-size: 13px;
}
.lines {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.chip .name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.stars {
  flex: none;
  letter-spacing: 1px;
}
.stars.bronze {
  color: var(--ll-bronze);
}
.stars.silver {
  color: var(--ll-silver);
}
.stars.gold {
  color: var(--ll-gold);
}
.stars.master {
  color: var(--ll-master);
}
.stars .dim {
  color: var(--ll-ink);
  opacity: 0.18;
}
.state {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
}
.lock {
  width: 12px;
  height: 12px;
  fill: currentColor;
}
.foot {
  display: flex;
  gap: 10px;
  padding-bottom: 6px;
}
.gbtn {
  border: 0;
  border-radius: 999px;
  padding: 10px 22px;
  background: var(--ll-pill);
  color: var(--ll-ink);
  font: inherit;
  font-weight: 700;
  box-shadow: 0 2px 8px var(--ll-shadow);
}
.gbtn:disabled {
  opacity: 0.7;
}
@keyframes glow {
  50% {
    outline-color: var(--ll-badge);
  }
}
@media (prefers-reduced-motion: reduce) {
  .bay.cur {
    animation: none;
  }
}
</style>
