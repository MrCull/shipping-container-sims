<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { useAudioStore } from '@/stores/audio'
import { t } from '../i18n/messages'
import { samples, sampleUrls, truckSamples, type Sample } from '../modules/soundSettings'
import { HORN_MS } from '../modules/soundPlayer'
import { useTwinStore } from '../store/twinStore'

const store = useTwinStore()
const audio = useAudioStore()
const dialog = ref<HTMLDialogElement>()
const playing = ref<Sample>()
const failed = ref(false)
let player: HTMLAudioElement | undefined
let timer: ReturnType<typeof setTimeout> | undefined

function stop() {
  clearTimeout(timer)
  player?.pause()
  player = undefined
  playing.value = undefined
  store.previewingSound = false
}

function preview(sample: Sample) {
  const same = playing.value === sample
  stop()
  failed.value = false
  if (same || !audio.sfxGain) return
  const clip = new Audio(sampleUrls[sample])
  player = clip
  playing.value = sample
  store.previewingSound = true
  clip.volume = audio.gainFor(1, 'sfx')
  clip.onended = () => { if (player === clip) stop() }
  void clip.play().then(() => {
    if (player === clip && (sample === 'hornLarge' || sample === 'hornSmall')) timer = setTimeout(stop, HORN_MS)
  }).catch(() => {
    if (player !== clip) return
    stop()
    failed.value = true
  })
}

watch(() => audio.sfxGain, gain => {
  if (!gain) stop()
  else if (player) player.volume = audio.gainFor(1, 'sfx')
})
onBeforeUnmount(stop)
</script>

<template>
  <Teleport to="#sim-header-slot">
    <button
      class="launch tt-skin"
      :aria-label="t('sounds.title')"
      :title="t('sounds.title')"
      @click="dialog?.showModal()"
    >
      {{ t('sounds.open') }}
    </button>
  </Teleport>
  <dialog
    ref="dialog"
    aria-labelledby="sounds-heading"
    @close="stop"
    @keydown.stop
  >
    <header>
      <h2 id="sounds-heading">
        {{ t('sounds.title') }}
      </h2>
      <button @click="dialog?.close()">
        {{ t('sounds.close') }}
      </button>
    </header>
    <p>{{ t('sounds.hint') }}</p>
    <div class="presets">
      <button @click="store.enabledSamples = [...truckSamples]">
        {{ t('sounds.trucks') }}
      </button>
      <button @click="store.enabledSamples = [...samples]">
        {{ t('sounds.all') }}
      </button>
      <button @click="store.enabledSamples = []">
        {{ t('sounds.none') }}
      </button>
    </div>
    <button
      v-if="audio.soundMuted"
      class="unmute"
      @click="audio.setSoundMuted(false)"
    >
      {{ t('sounds.unmute') }}
    </button>
    <p v-else-if="!audio.sfxGain">
      {{ t('sounds.zero') }}
    </p>
    <p
      v-if="failed"
      role="alert"
    >
      {{ t('sounds.failed') }}
    </p>
    <div
      v-for="id in samples"
      :key="id"
      class="sample"
    >
      <label>
        <input
          v-model="store.enabledSamples"
          type="checkbox"
          :value="id"
        >
        {{ t(`sounds.${id}`) }}
      </label>
      <button
        :disabled="!audio.sfxGain"
        :aria-pressed="playing === id"
        :aria-label="t(playing === id ? 'sounds.stop' : 'sounds.play') + ' ' + t(`sounds.${id}`)"
        @click="preview(id)"
      >
        {{ t(playing === id ? 'sounds.stop' : 'sounds.play') }}
      </button>
    </div>
  </dialog>
</template>

<style scoped>
dialog {
  width: min(26rem, 92vw);
  max-height: 88dvh;
  box-sizing: border-box;
  margin: auto;
  padding: 0 1rem 1rem;
  background: var(--tt-surface);
  color: var(--tt-text);
  border: 1px solid var(--tt-border-strong);
  border-radius: 14px;
  font: 0.9rem/1.4 var(--tt-font);
}
dialog::backdrop { background: var(--tt-scrim); }
header, .sample, .presets, label { display: flex; align-items: center; gap: .5rem; }
header, .sample { justify-content: space-between; }
header { position: sticky; top: 0; padding: 1rem 0 .5rem; background: var(--tt-surface); }
h2 { margin: 0; font-size: 1.1rem; }
p { margin: .25rem 0 .9rem; }
.presets { flex-wrap: wrap; margin-bottom: .75rem; }
.sample { padding: .3rem 0; border-top: 1px solid var(--tt-border); }
label { cursor: pointer; flex: 1; min-height: 2rem; }
input { accent-color: var(--tt-accent); width: 1rem; height: 1rem; }
button {
  cursor: pointer;
  padding: .38rem .65rem;
  font: 600 .8rem var(--tt-font);
  color: var(--tt-text);
  border: 1px solid var(--tt-border-strong);
  border-radius: var(--tt-radius-sm);
  background: var(--tt-surface-raised);
}
button:disabled { cursor: default; opacity: .5; }
button:enabled:hover, button[aria-pressed=true], .unmute { color: var(--tt-accent); border-color: currentColor; }
.unmute { width: 100%; margin-bottom: .75rem; }
.launch { background: var(--tt-panel-strong); }
</style>
