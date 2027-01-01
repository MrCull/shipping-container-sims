/**
 * Web Worker entry of the strategy comparison (#653) and the shuttle challenge (#659): runs one replicate per message, headless, and answers with its figures.
 * It is not the worker of the 3D run (`engine.worker.ts`), so that run is never touched.
 */
import { executeReplicateHeadless, executeSafely, type ReplicatePlan } from '../experiment/replicate'

/** Minimal worker scope (the app tsconfig uses DOM types, not WebWorker). */
const scope = self as unknown as {
  postMessage(message: unknown): void
  addEventListener(type: 'message', listener: (e: MessageEvent<ReplicatePlan>) => void): void
}

scope.addEventListener('message', (e) => {
  scope.postMessage({ ...executeSafely(executeReplicateHeadless, e.data), summary: undefined })
})
