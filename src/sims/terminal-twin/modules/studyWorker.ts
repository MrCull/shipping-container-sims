/** Makes the worker of the what-if studies (#663, #664, #665); a seam for tests. */
import type { StudyAnswer, StudyRequest } from '../worker/study'

export interface StudyWorker {
  postMessage(request: StudyRequest): void
  terminate(): void
  onmessage: ((e: MessageEvent<StudyAnswer>) => void) | null
  onerror: ((e: ErrorEvent) => void) | null
}

export const createStudyWorker = (): StudyWorker => new Worker(new URL('../worker/study.worker.ts', import.meta.url), { type: 'module' })
