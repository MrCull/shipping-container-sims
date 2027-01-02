/** What `study.worker.ts` does with a request (#663, #664, #665), apart from it so that Node can test it. One request, some notes of progress, one answer; stopping the worker stops the runs. */
import { StudyError, type KnownRun, type OnProgress } from '../study/common'
import { runCraneStudy, type CraneStudy, type CraneStudyInput } from '../study/cranes'
import { evaluateForecasts, type ForecastReport } from '../study/forecast/evaluate'
import { readShiftFile, type FileIssue } from '../study/forecast/shiftFile'
import { simulateForecasts, type ForecastStudyInput } from '../study/forecast/simulate'
import type { ForecastData } from '../study/forecast/types'
import { runOutageStudy, type OutageRequest, type OutageStudy } from '../study/outage'
import { presets } from '../terminals/presets'

export type StudyRequest =
  | { kind: 'cranes'; input: CraneStudyInput; known?: KnownRun }
  | { kind: 'outage'; input: OutageRequest; known?: KnownRun }
  | { kind: 'forecast'; input: ForecastStudyInput; minDays: number }
  /** The text of a shift file. */
  | { kind: 'shifts'; text: string; minDays: number }

export interface ForecastResult {
  report: ForecastReport
  data: ForecastData
  excluded: FileIssue[]
}

export type StudyAnswer =
  | { type: 'progress'; done: number; of: number }
  | { type: 'cranes'; result: CraneStudy }
  | { type: 'outage'; result: OutageStudy }
  | { type: 'forecast'; result: ForecastResult }
  /** `code` picks the screen's words, `message` is the study's own. */
  | { type: 'refused'; code: string; message: string; issues: FileIssue[] }

function answer(r: StudyRequest, onProgress: OnProgress): StudyAnswer {
  if (r.kind === 'cranes') return { type: 'cranes', result: runCraneStudy({ ...r.input, known: r.known }, onProgress) }
  if (r.kind === 'outage') return { type: 'outage', result: runOutageStudy({ ...r.input, known: r.known }, onProgress) }
  let data: ForecastData
  let excluded: FileIssue[] = []
  if (r.kind === 'forecast') data = simulateForecasts(r.input, onProgress)
  else {
    let file: unknown
    try {
      file = JSON.parse(r.text)
    } catch (err) {
      throw new StudyError('no-json', `this is not a JSON file: ${(err as Error).message}`)
    }
    const read = readShiftFile(file, (name) => presets[name]?.() ?? null)
    if (!read.data) return { type: 'refused', code: 'bad-file', message: '', issues: read.errors }
    ;({ data, excluded } = { data: read.data, excluded: read.excluded })
  }
  return { type: 'forecast', result: { report: evaluateForecasts(data, { minDays: r.minDays }), data, excluded } }
}

export function answerStudyRequest(request: StudyRequest, post: (a: StudyAnswer) => void): void {
  try {
    post(answer(request, (done, of) => post({ type: 'progress', done, of })))
  } catch (err) {
    post({ type: 'refused', code: err instanceof StudyError ? err.code : 'failed', message: err instanceof Error ? err.message : String(err), issues: [] })
  }
}
