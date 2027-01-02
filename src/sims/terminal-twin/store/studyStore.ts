/** The what-if studies (#663, #664, #665): what is asked, the worker on its way and the answer. Apart from `twinStore.ts`: a study makes its own runs and never touches the one on screen. Nothing is saved but how fast this computer was (`studyPace.ts`). */
import { defineStore } from 'pinia'
import { computed, markRaw, ref, shallowRef, toRaw } from 'vue'
import { keepStudyPace, studyPace } from '../modules/studyPace'
import { createStudyWorker, type StudyWorker } from '../modules/studyWorker'
import { parseParam } from '../modules/strategyTuning'
import type { ScenarioConfig } from '../scenario/types'
import { DEFAULT_OUTAGE_S, FOLLOW_UP_S } from '../study/outage'
import { craneRuns, craneWork, durationOf, forecastWork, isLong, outageWork, runWork, startDays, timeLeft, type Duration, type Pace } from '../study/estimate'
import { MIN_CALIBRATION_DAYS, evaluateForecasts } from '../study/forecast/evaluate'
import type { ForecastData } from '../study/forecast/types'
import { boxMoves, type StudyProgress } from '../study/progress'
import type { StudyAnswer, StudyRequest } from '../worker/study'
import { useTwinStore } from './twinStore'

export type StudySubject = { kind: 'cranes'; vesselId: string } | { kind: 'outage'; ascId: string } | { kind: 'forecast' }
export type StudyResult = Exclude<StudyAnswer, { type: 'progress' | 'days' | 'refused' }>
type Refusal = Extract<StudyAnswer, { type: 'refused' }>

/** A file is read whole, in memory. */
export const MAX_SHIFT_FILE_BYTES = 20 * 1024 * 1024

const hasJudged = (data: ForecastData | null): boolean => data?.shifts.some((s) => s.group === 'test') ?? false

export const useStudyStore = defineStore('terminal-twin-study', () => {
  const twin = useTwinStore()
  const subject = shallowRef<StudySubject | null>(null)
  /** The run the study is about, as it was when the window opened. */
  const run = shallowRef<{ scenario: ScenarioConfig; seed: number; atS: number; known: { events: number; hash: string } } | null>(null)

  // as typed
  const transfer = ref(true)
  const minutesText = ref(String(DEFAULT_OUTAGE_S / 60))
  const followText = ref(String(FOLLOW_UP_S / 3600))
  const daysText = ref({ fit: '', calibration: '', test: '' })
  const file = shallowRef<File | null>(null)

  const running = ref(false)
  const progress = shallowRef<StudyProgress | null>(null)
  const elapsedS = ref(0)
  /** What the days of a forecast study gave so far; kept when it stops early. */
  const soFar = shallowRef<ForecastData | null>(null)
  /** As measured here before, for this terminal if there was one. */
  const pace = shallowRef<Pace | null>(null)
  /** The first estimate of the study that runs (s); null = there was none. */
  let likelyS: number | null = null
  let startedAt = 0
  let ticker: ReturnType<typeof setInterval> | undefined
  const result = shallowRef<StudyResult | null>(null)
  const refusal = shallowRef<Refusal | null>(null)
  let worker: StudyWorker | null = null
  /** Counts the starts: a file that is still being read belongs to one of them. */
  let turn = 0

  function cancel(): void {
    turn++
    worker?.terminate()
    worker = null
    clearInterval(ticker)
    running.value = false
  }
  function clear(): void {
    cancel()
    result.value = null
    refusal.value = null
    progress.value = null
    soFar.value = null
  }

  /** Opens the window on the run as it stands; the run waits meanwhile. */
  function show(about: StudySubject): void {
    clear()
    twin.pause()
    const c = twin.controller()
    const model = c?.model
    run.value = c?.info && model ? markRaw({ scenario: toRaw(model.config), seed: model.seed, atS: c.displayTime, known: { events: c.info.eventsTotal, hash: c.info.eventLogHash } }) : null
    subject.value = about
    pace.value = run.value && studyPace(run.value.scenario.name)
    if (!run.value) return
    const { fit, calibration, test } = startDays(run.value.scenario, pace.value)
    daysText.value = { fit: String(fit), calibration: String(calibration), test: String(test) }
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
  const outageEndS = computed(() => (run.value && outageS.value !== null && followS.value !== null ? run.value.atS + outageS.value * 60 + followS.value * 3600 : null))
  /** How much there is to run, as asked now; null = nothing to run, or not known. */
  const work = computed<number | null>(() => {
    const about = subject.value
    if (!run.value || !about || problem.value !== null) return null
    const { scenario, atS } = run.value
    if (about.kind === 'cranes') return craneWork(scenario, about.vesselId, transfer.value)
    if (about.kind === 'outage') return outageEndS.value === null ? null : outageWork(scenario, atS, outageEndS.value)
    return file.value || !days.value ? null : forecastWork(scenario, days.value)
  })
  const estimate = computed<(Duration & { measured: boolean; long: boolean }) | null>(() => {
    if (work.value === null) return null
    const d = durationOf(work.value, pace.value)
    return { ...d, measured: pace.value?.same ?? false, long: isLong(d) }
  })
  const runs = computed(() => (subject.value?.kind === 'cranes' ? craneRuns(transfer.value) : subject.value?.kind === 'outage' ? 3 : days.value ? days.value.fit + days.value.calibration + days.value.test : 0))
  const leftS = computed(() => (likelyS === null || !progress.value ? null : timeLeft(likelyS, progress.value.share, elapsedS.value)))
  /** Stopping now still gives an answer. */
  const canJudge = computed(() => running.value && hasJudged(soFar.value))
  const canStart = computed(() => !running.value && problem.value === null && (run.value !== null || file.value !== null))

  function judgeSoFar(): Extract<StudyResult, { type: 'forecast' }> | null {
    const data = soFar.value
    if (!data || !hasJudged(data)) return null
    const done = data.shifts.length + (data.failed?.length ?? 0)
    return { type: 'forecast', result: markRaw({ report: evaluateForecasts(data, { minDays: MIN_CALIBRATION_DAYS }), data, excluded: [], partial: { done, of: runs.value } }) }
  }
  /** Ends the study at once; a forecast study keeps the days it has. */
  function stop(): void {
    cancel()
    result.value = judgeSoFar()
  }

  /** The next estimate is made with this one's pace. */
  function keepPace(done: number | null, scenarioName: string | undefined): void {
    if (done && scenarioName) keepStudyPace(scenarioName, (performance.now() - startedAt) / 1000 / done)
    if (done && scenarioName) pace.value = studyPace(scenarioName)
  }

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
    likelyS = estimate.value?.likelyS ?? null
    const planned = work.value
    startedAt = performance.now()
    elapsedS.value = 0
    ticker = setInterval(() => (elapsedS.value = (performance.now() - startedAt) / 1000), 1000)
    const fail = (message: string): void => {
      stop()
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
          // fewer runs than planned or not, the bar never goes back
          progress.value = { ...data.progress, share: Math.max(data.progress.share, progress.value?.share ?? 0) }
          return
        }
        if (data.type === 'days') {
          soFar.value = markRaw(data.data)
          return
        }
        if (data.type === 'refused') {
          stop()
          refusal.value = data
          return
        }
        cancel()
        const scenario = run.value?.scenario
        // the crane study may have needed fewer runs, or shorter ones
        if (planned !== null) keepPace(data.type === 'cranes' && scenario && progress.value ? progress.value.work * runWork(boxMoves(scenario)) : planned, scenario?.name)
        result.value = markRaw(data)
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

  return { subject, run, transfer, minutesText, followText, daysText, days, file, running, progress, elapsedS, leftS, estimate, runs, outageEndS, result, refusal, problem, canStart, canJudge, show, pickFile, start, stop, close }
})
