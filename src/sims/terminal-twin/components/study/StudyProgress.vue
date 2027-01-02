<script setup lang="ts">
/** A study on its way (#685): how far, what is being run, the time gone and roughly the time left. */
import { computed } from 'vue'
import { useSplitText } from '../../composables/useSplitText'
import { useStudyText } from '../../composables/useStudyText'
import { t } from '../../i18n/messages'
import { useStudyStore } from '../../store/studyStore'
import type { StudyStep } from '../../study/progress'

const c = useStudyStore()
const { num, roughly } = useStudyText()
const { nameOf } = useSplitText(() => ({ scenario: c.run!.scenario, vesselId: c.subject?.kind === 'cranes' ? c.subject.vesselId : '' }))

function stepText(s: StudyStep): string {
  if (s.kind === 'split') return nameOf(s.change)
  if (s.kind === 'outage') return t(`study.outage.arm.${s.arm}`)
  if (s.kind === 'day') return t(`study.step.${s.group}`, { n: s.n, of: s.of })
  return t(`study.step.${s.kind}`)
}
const step = computed(() => {
  const p = c.progress
  return p ? t(p.step.kind === 'day' ? 'study.step.day' : 'study.step.run', { run: p.run, of: p.of, what: stepText(p.step) }) : t('study.step.start')
})
const share = computed(() => c.progress?.share ?? 0)
const gone = computed(() => {
  const s = Math.floor(c.elapsedS)
  const pad = (n: number): string => String(n).padStart(2, '0')
  const h = Math.floor(s / 3600)
  return `${h > 0 ? `${h}:` : ''}${h > 0 ? pad(Math.floor(s / 60) % 60) : Math.floor(s / 60)}:${pad(s % 60)}`
})
const left = computed(() => (c.leftS === null ? '' : c.leftS < 60 ? t('study.left.short') : t('study.left', { time: roughly(c.leftS) })))
</script>

<template>
  <div
    class="progress"
    data-testid="tt-study-progress"
  >
    <p
      class="step"
      role="status"
      data-testid="tt-study-step"
    >
      {{ step }}
    </p>
    <progress
      max="1"
      :value="share"
      :aria-label="t('study.running')"
    />
    <p class="muted figures">
      <span data-testid="tt-study-share">{{ t('study.share', { pct: num(Math.floor(share * 100)) }) }}</span>
      <span data-testid="tt-study-elapsed">{{ t('study.elapsed', { time: gone }) }}</span>
      <span
        v-if="left"
        data-testid="tt-study-left"
      >{{ left }}</span>
    </p>
  </div>
</template>

<style scoped src="../modals/runsDialog.css"></style>
<style scoped>
.progress {
  display: flex;
  flex: 1 1 18rem;
  flex-direction: column;
  gap: 0.3rem;
}

.step {
  font-weight: 600;
}

progress {
  flex: none;
  width: 100%;
}

.figures {
  display: flex;
  flex-wrap: wrap;
  gap: 0.2rem 1.2rem;
  font-variant-numeric: tabular-nums;
}
</style>
