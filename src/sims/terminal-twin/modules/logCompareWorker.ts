/** Makes the worker that compares two event-log files (#660); a seam for tests. */
import type { LogAnswer, LogRequest } from '../worker/logCompare'

export interface LogWorker {
  postMessage(request: LogRequest): void
  terminate(): void
  onmessage: ((e: MessageEvent<LogAnswer>) => void) | null
  onerror: ((e: ErrorEvent) => void) | null
}

export const createLogWorker = (): LogWorker => new Worker(new URL('../worker/logCompare.worker.ts', import.meta.url), { type: 'module' })
