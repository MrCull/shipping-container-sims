<script setup lang="ts">
/**
 * Control scheme A: a floating joystick. Press anywhere in the pad and the stick appears under the finger; push
 * sideways to travel the trolley and up or down to hoist, both at once. A quick flick up or down starts the travel
 * or approach height move. Mapping, dead zone and flick rules are in modules/controls.ts; this only feeds pointers.
 */
import { ref } from 'vue'
import { createFlick, joystickAxes } from '../../modules/controls'
import type { AutoTarget } from '../../types/engine'

/** The side of the screen the pad sits on (left for a right-handed layout). */
defineProps<{ side?: 'left' | 'right' }>()
const emit = defineEmits<{ axes: [trolley: number, hoist: number]; flick: [target: AutoTarget] }>()
const RADIUS = 48
const knob = ref({ x: 0, y: 0 })
const base = ref<{ x: number; y: number } | null>(null)
const flick = createFlick()
let pointer: number | null = null
let origin = { x: 0, y: 0 }

function down(e: PointerEvent): void {
  if (pointer !== null) return
  pointer = e.pointerId
  origin = { x: e.clientX, y: e.clientY }
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
  base.value = { x: e.clientX - r.left, y: e.clientY - r.top }
  ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
  flick.start(e.timeStamp)
  move(e)
}
function move(e: PointerEvent): void {
  if (e.pointerId !== pointer) return
  const a = joystickAxes(e.clientX - origin.x, e.clientY - origin.y, RADIUS)
  knob.value = { x: a.knobX, y: a.knobY }
  flick.sample(a.nx, a.ny)
  emit('axes', a.trolley, a.hoist)
}
function end(e: PointerEvent, cancelled: boolean): void {
  if (e.pointerId !== pointer) return
  pointer = null
  knob.value = { x: 0, y: 0 }
  base.value = null
  emit('axes', 0, 0)
  const target = flick.end(e.timeStamp, cancelled)
  if (target) emit('flick', target)
}
</script>

<template>
  <div
    class="joy-pad"
    :class="{ right: side === 'right' }"
    data-testid="ll-joystick"
    @pointerdown="down"
    @pointermove="move"
    @pointerup="end($event, false)"
    @pointercancel="end($event, true)"
    @lostpointercapture="end($event, true)"
  >
    <div
      class="joy"
      :class="{ floating: base }"
      :style="base ? { left: `${base.x}px`, top: `${base.y}px` } : undefined"
    >
      <div
        class="knob"
        :style="{ transform: `translate(calc(-50% + ${knob.x}px), calc(-50% + ${knob.y}px))` }"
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
  padding: 0 0 12px max(24px, env(safe-area-inset-left));
  pointer-events: auto;
}
.joy-pad.right {
  left: auto;
  right: 0;
  align-items: flex-end;
  padding: 0 max(24px, env(safe-area-inset-right)) 12px 0;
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
.joy.floating {
  position: absolute;
  transform: translate(-50%, -50%);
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
