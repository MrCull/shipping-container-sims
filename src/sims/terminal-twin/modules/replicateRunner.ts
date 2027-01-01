/** Runs the replicates of a comparison (#653) one after another in a Web Worker of its own, and can be stopped at any moment. */
import type { ReplicatePlan, ReplicateResult } from '../experiment/replicate'

/** The part of a Worker that is used, so that a test can stand in for it. */
export interface ReplicateWorker {
  postMessage(plan: ReplicatePlan): void
  terminate(): void
  onmessage: ((e: MessageEvent<ReplicateResult>) => void) | null
  onerror: ((e: ErrorEvent) => void) | null
}

export const createReplicateWorker = (): ReplicateWorker => new Worker(new URL('../worker/experiment.worker.ts', import.meta.url), { type: 'module' })

export interface ReplicateHooks {
  /** A replicate has ended; `index` is its place in the list. */
  onResult: (index: number, result: ReplicateResult) => void
  /** All have ended. Not called after a cancel. */
  onDone: () => void
}

/** Starts at once. A worker that breaks down costs its own replicate, as an invalid one; the rest go on in a new worker. */
export function runReplicates(plans: readonly ReplicatePlan[], hooks: ReplicateHooks, createWorker = createReplicateWorker): { cancel: () => void } {
  let worker: ReplicateWorker | null = null
  let at = 0
  let cancelled = false

  function stop(): void {
    worker?.terminate()
    worker = null
  }

  function next(): void {
    if (at === plans.length) {
      stop()
      hooks.onDone()
      return
    }
    if (!worker) {
      const own = createWorker()
      // a worker that was stopped may still have a message on its way: it is not the one in use any more
      own.onmessage = (e) => own === worker && ended(e.data)
      own.onerror = (e) => {
        if (own !== worker) return
        stop()
        ended({ kpis: {}, invariantViolations: 0, firstError: null, wallMs: 0, error: e.message || 'worker error' })
      }
      worker = own
    }
    worker.postMessage(plans[at])
  }

  function ended(result: ReplicateResult): void {
    hooks.onResult(at++, result)
    if (!cancelled) next()
  }

  next()
  return {
    cancel() {
      cancelled = true
      stop()
    },
  }
}
