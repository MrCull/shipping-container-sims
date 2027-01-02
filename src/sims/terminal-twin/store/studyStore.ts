/** The what-if studies (#663, #664, #665): what is asked, the worker on its way and the answer. Apart from `twinStore.ts`: a study makes its own runs and never touches the one on screen. Nothing is saved. */
import { defineStore } from 'pinia'
import { computed, markRaw, ref, shallowRef, toRaw } from 'vue'
import { createStudyWorker, type StudyWorker } from '../modules/studyWorker'
import { parseParam } from '../modules/strategyTuning'
import type { ScenarioConfig } from '../scenario/types'
import { DEFAULT_OUTAGE_S, FOLLOW_UP_S } from '../study/outage'
import { MIN_CALIBRATION_DAYS } from '../study/forecast/evaluate'
import type { StudyAnswer, StudyRequest } from '../worker/study'
import { useTwinStore } from './twinStore'

export type StudySubject = { kind: 'cranes'; vesselId: string } | { kind: 'outage'; ascId: string } | { kind: 'forecast' }
export type StudyResult = Exclude<StudyAnswer, { type: 'progress' | 'refused' }>
type Refusal = Extract<StudyAnswer, { type: 'refused' }>

/** A file is read whole, in memory. */
export const MAX_SHIFT_FILE_BYTES = 20 * 1024 * 1024

export const useStudyStore = defineStore('terminal-twin-study', () => {
  const twin = useTwinStore()
  const subject = shallowRef<StudySubject | null>(null)
  /** The run the study is about, as it was when the window opened. */
  const run = shallowRef<{ scenario: ScenarioConfig; seed: number; atS: number; known: { events: number; hash: string } } | null>(null)

  // as typed
  const transfer = ref(true)
  const minutesText = ref(String(DEFAULT_OUTAGE_S / 60))
  const followText = ref(String(FOLLOW_UP_S / 3600))
  const daysText = ref({ fit: '5', calibration: String(MIN_CALIBRATION_DAYS), test: '10' })
  const file = shallowRef<File | null>(null)

  const running = ref(false)
  const progress = ref<{ done: number; of: number }>({ done: 0, of: 0 })
  const result = shallowRef<StudyResult | null>(null)
  const refusal = shallowRef<Refusal | null>(null)
  let worker: StudyWorker | null = null
  /** Counts the starts: a file that is still being read belongs to one of them. */
  let turn = 0

  function cancel(): void {
    turn++
    worker?.terminate()
    worker = null
    running.value = false
  }
  function clear(): void {
    cancel()
    result.value = null
    refusal.value = null
  }

  /** Opens the window on the run as it stands; the run waits meanwhile. */
  function show(about: StudySubject): void {
    clear()
    twin.pause()
    const c = twin.controller()
    const model = c?.model
    run.value = c?.info && model ? markRaw({ scenario: toRaw(model.config), seed: model.seed, atS: c.displayTime, known: { events: c.info.eventsTotal, hash: c.info.eventLogHash } }) : null
    subject.value = about
  }

  const outageS = computed(() => parseParam(minutesText.value, { min: 1, max: 1440 }))
  const followS = computed(() => parseParam(followText.value, { min: 0.25, max: 48 }))
  const days = computed(() => {
    const of = (text: string, min: number): number | null => {
      const n = parseParam(text, { min, max: 200 })
      return n !== null && Number.isInteger(n) ? n : null
    }
    const [fit, calibration, test] = [of(daysText.value.fit, 0), of(daysText.value.calibration, 0), of(daysText.value.test, 1)]
    return fit === null || calibration === null || test === null ? null : { fit, calibration, test }
  })
  const problem = computed<'minutes' | 'follow' | 'days' | 'file' | null>(() => {
    if (subject.value?.kind === 'outage') return outageS.value === null ? 'minutes' : followS.value === null ? 'follow' : null
    if (subject.value?.kind !== 'forecast') return null
    if (file.value) return file.value.size > MAX_SHIFT_FILE_BYTES ? 'file' : null
    return days.value === null ? 'days' : null
  })
  const canStart = computed(() => !running.value && problem.value === null && (run.value !== null || file.value !== null))

  async function requestOf(about: StudySubject): Promise<StudyRequest> {
    if (about.kind === 'forecast' && file.value) return { kind: 'shifts', text: await file.value.text(), minDays: MIN_CALIBRATION_DAYS }
    const { scenario, seed, atS, known } = run.value as NonNullable<typeof run.value>
    if (about.kind === 'cranes') return { kind: 'cranes', input: { scenario, seed, vesselId: about.vesselId, transfer: transfer.value }, known }
    if (about.kind === 'forecast') return { kind: 'forecast', input: { workloads: [{ name: scenario.name, scenario }], days: days.value as NonNullable<typeof days.value>, seed }, minDays: MIN_CALIBRATION_DAYS }
    const durationS = (outageS.value as number) * 60
    return { kind: 'outage', input: { scenario, seed, ascId: about.ascId, at: atS, durationS, horizonS: atS + durationS + (followS.value as number) * 3600 }, known }
  }

  async function start(): Promise<void> {
    const about = subject.value
    if (!about || !canStart.value) return
    clear()
    const own = turn
    running.value = true
    progress.value = { done: 0, of: 0 }
    const fail = (message: string): void => {
      cancel()
      refusal.value = { type: 'refused', code: 'failed', message, issues: [] }
    }
    try {
      const request = await requestOf(about)
      if (own !== turn) return
      const w = createStudyWorker()
      worker = w
      // a worker that was stopped may still have an answer on its way
      w.onmessage = ({ data }) => {
        if (w !== worker) return
        if (data.type === 'progress') {
          progress.value = { done: data.done, of: data.of }
          return
        }
        cancel()
        if (data.type === 'refused') refusal.value = data
        else result.value = markRaw(data)
      }
      w.onerror = (e) => {
        if (w === worker) fail(e.message)
      }
      w.postMessage(request)
    } catch (err) {
      if (own === turn) fail(err instanceof Error ? err.message : String(err))
    }
  }

  function pickFile(f: File | null): void {
    clear()
    file.value = f
  }

  function close(): void {
    clear()
    file.value = null
    run.value = null
    subject.value = null
  }

  return { subject, run, transfer, minutesText, followText, daysText, file, running, progress, result, refusal, problem, canStart, show, pickFile, start, cancel, close }
})
