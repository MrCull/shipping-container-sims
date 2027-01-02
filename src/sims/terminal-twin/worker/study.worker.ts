/** Web Worker entry of the what-if studies (#663, #664, #665): runs of its own, never the one on screen, and nothing leaves the browser. */
import { answerStudyRequest, type StudyRequest } from './study'

/** Minimal worker scope (the app tsconfig uses DOM types, not WebWorker). */
const scope = self as unknown as {
  postMessage(message: unknown): void
  addEventListener(type: 'message', listener: (e: MessageEvent<StudyRequest>) => void): void
}

scope.addEventListener('message', (e) => answerStudyRequest(e.data, (a) => scope.postMessage(a)))
