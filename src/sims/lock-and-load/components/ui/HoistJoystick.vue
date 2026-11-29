<script setup lang="ts">
/**
 * Floating joystick, vertical axis only in LL1: press anywhere in the pad, drag down to lower and up to hoist.
 * Emits the axis (-1 down to 1 up) and 0 on release.
 */
import { ref } from 'vue'

const emit = defineEmits<{ axis: [y: number] }>()
const RADIUS = 48
const knobY = ref(0)
let pointer: number | null = null
let originY = 0

function down(e: PointerEvent): void {
  if (pointer !== null) return
  pointer = e.pointerId
  originY = e.clientY
  ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
  move(e)
}
function move(e: PointerEvent): void {
  if (e.pointerId !== pointer) return
  const dy = Math.max(-RADIUS, Math.min(RADIUS, e.clientY - originY))
  knobY.value = dy
  emit('axis', Math.abs(dy) < 6 ? 0 : -dy / RADIUS)
}
function up(e: PointerEvent): void {
  if (e.pointerId !== pointer) return
  pointer = null
  knobY.value = 0
  emit('axis', 0)
}
</script>

<template>
  <div
    class="joy-pad"
    data-testid="ll-joystick"
    @pointerdown="down"
    @pointermove="move"
    @pointerup="up"
    @pointercancel="up"
  >
    <div class="joy">
      <div
        class="knob"
        :style="{ transform: `translate(-50%, calc(-50% + ${knobY}px))` }"
      />
      <span class="arrow up">▲</span>
      <span class="arrow down">▼</span>
    </div>
    <span class="label">Hold and drag here</span>
  </div>
</template>

<style scoped>
.joy-pad {
  position: absolute;
  left: 0;
  bottom: 0;
  width: 42%;
  height: 55%;
  touch-action: none;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: flex-end;
  padding: 0 0 12px 24px;
  pointer-events: auto;
}
.joy {
  position: relative;
  width: 112px;
  height: 112px;
  border-radius: 50%;
  border: 3px solid var(--ll-pill);
  background: rgba(255, 255, 255, 0.22);
  box-shadow: 0 2px 10px var(--ll-shadow);
}
.knob {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 52px;
  height: 52px;
  border-radius: 50%;
  background: var(--ll-pill);
  box-shadow: 0 2px 6px var(--ll-shadow);
}
.arrow {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  color: var(--ll-white);
  font-size: 12px;
  text-shadow: 0 1px 2px var(--ll-ink);
}
.arrow.up {
  top: 4px;
}
.arrow.down {
  bottom: 4px;
}
.label {
  margin-top: 6px;
  color: var(--ll-white);
  font-size: 12px;
  font-weight: 600;
  text-shadow: 0 1px 2px var(--ll-ink);
}
</style>
