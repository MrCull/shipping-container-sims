<script setup lang="ts">
/**
 * The settings card (LL11), opened from the pause card: every choice is one segmented row and is saved at once
 * through the store (modules/settings.ts). Holds the shared audio controls and the save export and import.
 */
import AudioControls from '@/components/AudioControls.vue'
import { GUIDANCE_SETTINGS } from '../../modules/guidance'
import type { Settings } from '../../modules/settings'
import { S } from '../../modules/strings'
import { VIEW_MODES } from '../../modules/viewLayout'

defineProps<{ settings: Settings; message: string }>()
const emit = defineEmits<{ change: [change: Partial<Settings>]; export: []; import: []; done: [] }>()

const schemes = [
  { v: 'joystick', label: S.schemeJoystick },
  { v: 'sliders', label: S.schemeSliders },
] as const
const hands = [
  { v: 'right', label: S.handName.right },
  { v: 'left', label: S.handName.left },
] as const
const onOff = [
  { v: true, label: S.on },
  { v: false, label: S.off },
] as const
const guidance = GUIDANCE_SETTINGS.map((v) => ({ v, label: S.guidanceName[v] }))
const cameras = VIEW_MODES.map((v) => ({ v, label: S.viewName[v] }))
const set = (change: Partial<Settings>) => emit('change', change)
</script>

<template>
  <div
    class="card settings"
    data-testid="ll-settings"
  >
    <h2>{{ S.settings }}</h2>
    <div class="row">
      <span>{{ S.setControls }}</span>
      <div class="seg">
        <button
          v-for="o in schemes"
          :key="o.v"
          type="button"
          :class="{ on: settings.scheme === o.v }"
          @click="set({ scheme: o.v })"
        >
          {{ o.label }}
        </button>
      </div>
    </div>
    <div class="row">
      <span>{{ S.setHand }}</span>
      <div class="seg">
        <button
          v-for="o in hands"
          :key="o.v"
          type="button"
          :data-testid="`ll-hand-${o.v}`"
          :class="{ on: settings.handed === o.v }"
          @click="set({ handed: o.v })"
        >
          {{ o.label }}
        </button>
      </div>
    </div>
    <div class="row">
      <span>{{ S.setHaptics }}</span>
      <div class="seg">
        <button
          v-for="o in onOff"
          :key="String(o.v)"
          type="button"
          :class="{ on: settings.haptics === o.v }"
          @click="set({ haptics: o.v })"
        >
          {{ o.label }}
        </button>
      </div>
    </div>
    <div class="row">
      <span>{{ S.setSteady }}<small>{{ S.steadyNote }}</small></span>
      <div class="seg">
        <button
          v-for="o in onOff"
          :key="String(o.v)"
          type="button"
          :class="{ on: settings.steadyHands === o.v }"
          @click="set({ steadyHands: o.v })"
        >
          {{ o.label }}
        </button>
      </div>
    </div>
    <div class="row">
      <span>{{ S.setGuidance }}</span>
      <div class="seg">
        <button
          v-for="o in guidance"
          :key="o.v"
          type="button"
          :class="{ on: settings.guidance === o.v }"
          @click="set({ guidance: o.v })"
        >
          {{ o.label }}
        </button>
      </div>
    </div>
    <div class="row">
      <span>{{ S.setCamera }}</span>
      <div class="seg">
        <button
          v-for="o in cameras"
          :key="o.v"
          type="button"
          :class="{ on: settings.camera === o.v }"
          @click="set({ camera: o.v })"
        >
          {{ o.label }}
        </button>
      </div>
    </div>
    <div class="row">
      <span>{{ S.setSound }}</span>
      <AudioControls placement="inline" />
    </div>
    <div class="row">
      <span>{{ S.setSave }}</span>
      <div class="save">
        <button
          type="button"
          class="link-btn"
          data-testid="ll-export"
          @click="emit('export')"
        >
          {{ S.exportSave }}
        </button>
        <button
          type="button"
          class="link-btn"
          data-testid="ll-import"
          @click="emit('import')"
        >
          {{ S.importSave }}
        </button>
      </div>
    </div>
    <div
      v-if="message"
      class="msg"
    >
      {{ message }}
    </div>
    <button
      type="button"
      class="done"
      data-testid="ll-settings-done"
      @click="emit('done')"
    >
      {{ S.settingsDone }}
    </button>
  </div>
</template>

<style scoped>
.settings {
  background: var(--ll-white);
  border-radius: 20px;
  padding: 14px 18px;
  box-shadow: 0 8px 30px var(--ll-shadow);
  width: min(440px, calc(100vw - 24px));
  max-height: calc(100% - 24px);
  overflow-y: auto;
  touch-action: pan-y;
  display: flex;
  flex-direction: column;
  gap: 8px;
  text-align: left;
}
h2 {
  margin: 0 0 2px;
  text-align: center;
  font-size: 20px;
}
.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-weight: 700;
  font-size: 14px;
}
.row small {
  display: block;
  font-weight: 500;
  font-size: 11px;
  color: var(--ll-muted);
}
.seg {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  background: var(--ll-panel-soft);
  border-radius: 999px;
  padding: 3px;
  gap: 2px;
}
.seg button {
  border: 0;
  background: none;
  border-radius: 999px;
  min-height: 36px;
  padding: 0 11px;
  font-weight: 700;
  font-size: 13px;
  color: var(--ll-ink);
  cursor: pointer;
}
.seg button.on {
  background: var(--ll-ink);
  color: var(--ll-white);
}
.save {
  display: flex;
  gap: 14px;
}
.link-btn {
  border: 0;
  background: none;
  color: var(--ll-muted);
  text-decoration: underline;
  cursor: pointer;
  font-size: 14px;
  min-height: 36px;
}
.msg {
  text-align: center;
  font-size: 13px;
  color: var(--ll-muted);
}
.done {
  align-self: center;
  border: 0;
  background: var(--ll-go);
  color: var(--ll-white);
  font-weight: 800;
  font-size: 16px;
  border-radius: 999px;
  padding: 10px 32px;
  cursor: pointer;
}
</style>
