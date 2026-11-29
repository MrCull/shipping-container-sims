<script setup lang="ts">
/**
 * The onboarding thumb hint (LL9): an animated thumb showing one gesture (drag down, push sideways, flick up, tap
 * Lock) with one short line, from `thumbHint`. It never blocks input (pointer events pass through) and goes once
 * the store's hint is null.
 */
import type { ThumbHint } from '../../modules/onboarding'

defineProps<{ hint: ThumbHint }>()
</script>

<template>
  <div
    class="thumb-hint"
    :class="hint.gesture"
    data-testid="ll-thumb-hint"
    :data-control="hint.control"
  >
    <div class="text">
      {{ hint.text }}
    </div>
    <div class="track">
      <div class="thumb" />
    </div>
  </div>
</template>

<style scoped>
.thumb-hint {
  position: absolute;
  left: 50%;
  bottom: 96px;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  pointer-events: none;
  z-index: 5;
}
.thumb-hint.tap {
  bottom: 84px;
}
.text {
  background: var(--ll-pill);
  color: var(--ll-ink);
  border-radius: 999px;
  padding: 6px 14px;
  font-weight: 700;
  white-space: nowrap;
  box-shadow: 0 2px 8px var(--ll-shadow);
}
.track {
  position: relative;
  width: 120px;
  height: 90px;
}
.thumb {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 40px;
  height: 40px;
  margin: -20px 0 0 -20px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.9);
  box-shadow: 0 0 0 8px rgba(255, 255, 255, 0.3);
}
.down .thumb {
  animation: down 1.8s ease-in-out infinite;
}
.side .thumb {
  animation: side 1.8s ease-in-out infinite;
}
.flick .thumb {
  animation: flick 1.4s ease-out infinite;
}
.tap .track {
  height: 40px;
}
.tap .thumb {
  animation: tap 1s ease-in-out infinite;
}
@keyframes down {
  0%,
  15% {
    transform: translateY(-28px);
    opacity: 0;
  }
  30% {
    opacity: 1;
  }
  80% {
    transform: translateY(28px);
    opacity: 1;
  }
  100% {
    transform: translateY(28px);
    opacity: 0;
  }
}
@keyframes side {
  0%,
  100% {
    transform: translateX(-40px);
  }
  50% {
    transform: translateX(40px);
  }
}
@keyframes flick {
  0% {
    transform: translateY(20px);
    opacity: 0;
  }
  20% {
    opacity: 1;
  }
  45% {
    transform: translateY(-34px);
    opacity: 0;
  }
  100% {
    transform: translateY(-34px);
    opacity: 0;
  }
}
@keyframes tap {
  0%,
  100% {
    transform: scale(1);
  }
  50% {
    transform: scale(0.75);
  }
}
@media (prefers-reduced-motion: reduce) {
  .thumb {
    animation: none !important;
  }
}
</style>
