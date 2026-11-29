<script setup lang="ts">
/**
 * Control scheme B: a trolley slider for one thumb and a hoist slider for the other (sides from
 * `controlPlacement`; trolley left by default). Each springs back to the
 * centre on release; a quick flick of the hoist slider starts the travel or approach height move. Mapping, dead
 * zones and flick rules are in modules/controls.ts; this only feeds pointers.
 */
import { ref } from 'vue'
import { createFlick, sliderAxis } from '../../modules/controls'
import type { AutoTarget } from '../../types/engine'

withDefaults(defineProps<{ trolleySide?: 'left' | 'right'; hoistSide?: 'left' | 'right' }>(), {
  trolleySide: 'left',
  hoistSide: 'right',
})
const emit = defineEmits<{ axes: [trolley: number, hoist: number]; flick: [target: AutoTarget] }>()
const value = ref({ trolley: 0, hoist: 0 })
const out = { trolley: 0, hoist: 0 }
const pointers: Record<'trolley' | 'hoist', number | null> = { trolley: null, hoist: null }
const flick = createFlick()

function set(e: PointerEvent, axis: 'trolley' | 'hoist'): void {
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
  const f = axis === 'trolley' ? (e.clientX - r.left) / r.width : (e.clientY - r.top) / r.height
  const a = sliderAxis(f, axis)
  value.value = { ...value.value, [axis]: a.value }
  out[axis] = a.output
  if (axis === 'hoist') flick.sample(0, a.value)
  emit('axes', out.trolley, out.hoist)
}
function down(e: PointerEvent, axis: 'trolley' | 'hoist'): void {
  if (pointers[axis] !== null) return
  pointers[axis] = e.pointerId
  ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
  if (axis === 'hoist') flick.start(e.timeStamp)
  set(e, axis)
}
function move(e: PointerEvent, axis: 'trolley' | 'hoist'): void {
  if (e.pointerId === pointers[axis]) set(e, axis)
}
function end(e: PointerEvent, axis: 'trolley' | 'hoist', cancelled: boolean): void {
  if (e.pointerId !== pointers[axis]) return
  pointers[axis] = null
  value.value = { ...value.value, [axis]: 0 }
  out[axis] = 0
  emit('axes', out.trolley, out.hoist)
  if (axis === 'hoist') {
    const target = flick.end(e.timeStamp, cancelled)
    if (target) emit('flick', target)
  }
}
</script>

<template>
  <div
    class="slider trolley"
    :class="trolleySide"
    data-testid="ll-slider-trolley"
    @pointerdown="down($event, 'trolley')"
    @pointermove="move($event, 'trolley')"
    @pointerup="end($event, 'trolley', false)"
    @pointercancel="end($event, 'trolley', true)"
    @lostpointercapture="end($event, 'trolley', true)"
  >
    <div
      class="thumb"
      :style="{ left: `${50 + value.trolley * 40}%` }"
    />
  </div>
  <div
    class="slider hoist"
    :class="hoistSide"
    data-testid="ll-slider-hoist"
    @pointerdown="down($event, 'hoist')"
    @pointermove="move($event, 'hoist')"
    @pointerup="end($event, 'hoist', false)"
    @pointercancel="end($event, 'hoist', true)"
    @lostpointercapture="end($event, 'hoist', true)"
  >
    <div
      class="thumb"
      :style="{ top: `${50 - value.hoist * 40}%` }"
    />
  </div>
</template>

<style scoped>
.slider {
  position: absolute;
  pointer-events: auto;
  touch-action: none;
  border-radius: 999px;
  border: 3px solid var(--ll-pill);
  background: rgba(255, 255, 255, 0.22);
  box-shadow: 0 2px 10px var(--ll-shadow);
}
.slider.trolley {
  bottom: 24px;
  width: min(36%, 260px);
  height: 56px;
}
.slider.hoist {
  bottom: 24px;
  width: 56px;
  height: min(55%, 200px);
}
.slider.left {
  left: max(24px, env(safe-area-inset-left));
}
.slider.right {
  right: max(24px, env(safe-area-inset-right));
}
/* Short landscape phones: the hoist slider clears the bay plan above it. */
@media (max-height: 460px) {
  .slider.hoist {
    height: 45%;
  }
}
.thumb {
  position: absolute;
  width: 48px;
  height: 48px;
  border-radius: 50%;
  background: var(--ll-pill);
  box-shadow: 0 2px 6px var(--ll-shadow);
  transform: translate(-50%, -50%);
}
.trolley .thumb {
  top: 50%;
}
.hoist .thumb {
  left: 50%;
}
</style>
