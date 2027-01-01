/** The comparison of two event-log files (#660): the files, the worker on its way and the result. Apart from `twinStore.ts`, as it never touches the run on screen; nothing is saved. */
import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import { LogFileError, MAX_LOG_BYTES, refusalOf, type LogFile, type LogRefusal } from '../modules/eventLogFile'
import type { LogComparison } from '../modules/logComparison'
import { createLogWorker, type LogWorker } from '../modules/logCompareWorker'

export const useLogCompareStore = defineStore('terminal-twin-log-compare', () => {
  const open = ref(false)
  const files = { a: shallowRef<LogFile | null>(null), b: shallowRef<LogFile | null>(null) }
  const comparison = shallowRef<LogComparison | null>(null)
  const refusal = shallowRef<LogRefusal | null>(null)
  const running = ref(false)
  let worker: LogWorker | null = null

  function cancel(): void {
    worker?.terminate()
    worker = null
    running.value = false
  }
  function clear(): void {
    cancel()
    comparison.value = null
    refusal.value = null
  }

  /** Any other file, or none, ends what was on its way and takes the old result away. */
  function pick(side: 'a' | 'b', file: LogFile | null): void {
    clear()
    files[side].value = file
  }

  const canStart = computed(() => !running.value && files.a.value !== null && files.b.value !== null)

  function start(): void {
    const [a, b] = [files.a.value, files.b.value]
    if (!canStart.value || !a || !b) return
    clear()
    // before the files go anywhere: too large is never read
    for (const [side, file] of [['a', a], ['b', b]] as const) {
      if (file.size > MAX_LOG_BYTES) {
        refusal.value = refusalOf(side, new LogFileError('size'))
        return
      }
    }
    running.value = true
    const fail = (message: string): void => {
      cancel()
      refusal.value = refusalOf(null, new Error(message))
    }
    try {
      const own = createLogWorker()
      worker = own
      // a worker that was stopped may still have an answer on its way
      own.onmessage = (e) => {
        if (own !== worker) return
        cancel()
        if (e.data.ok) comparison.value = e.data.comparison
        else refusal.value = e.data.refusal
      }
      own.onerror = (e) => {
        if (own === worker) fail(e.message)
      }
      own.postMessage({ a, b })
    } catch (err) {
      fail(err instanceof Error ? err.message : String(err))
    }
  }

  /** Files and result go with the window: they can be large, and they are on the user's disk. */
  function close(): void {
    clear()
    files.a.value = files.b.value = null
    open.value = false
  }

  return { open, fileA: files.a, fileB: files.b, comparison, refusal, running, canStart, pick, start, cancel, close }
})
