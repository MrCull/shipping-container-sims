/** Web Worker entry of the event-log comparison (#660): reads two files of the user and answers with a small report. Nothing leaves the browser, and the run's own worker is not involved. */
import { answerLogRequest, type LogRequest } from './logCompare'

/** Minimal worker scope (the app tsconfig uses DOM types, not WebWorker). */
const scope = self as unknown as {
  postMessage(message: unknown): void
  addEventListener(type: 'message', listener: (e: MessageEvent<LogRequest>) => void): void
}

scope.addEventListener('message', (e) => void answerLogRequest(e.data).then((answer) => scope.postMessage(answer)))
