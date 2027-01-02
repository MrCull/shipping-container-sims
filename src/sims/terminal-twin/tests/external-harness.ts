/** Scripted parts for the tests of outside shuttle decisions (#666): a clock that only moves when told, and a service played by the test. */
import { getStrategy, type ShcDispatchReply, type ShcDispatchRequest } from '../engine'
import { replyEnvelope, type RawReply, type RequestEnvelope } from '../external/contract'
import { createRecorder, type Clock, type Recorder, type RecorderOptions, type Transport, type TransportEvents } from '../external/recorder'
import { fixtures } from '../scenario/fixtures'
import type { ScenarioConfig } from '../scenario/types'

/** A fixture with this shcDispatch setting; the rest of its decisions stay. */
export function scenario(name: string, shcDispatch: NonNullable<NonNullable<ScenarioConfig['decisions']>['points']>['shcDispatch'] = { strategy: 'nearest-job' }): ScenarioConfig {
  const config = fixtures[name]
  return { ...config, decisions: { ...config.decisions, points: { ...config.decisions?.points, shcDispatch } } }
}

export interface FakeClock extends Clock {
  /** Move on by `ms`, firing each timer at its time, and let the recorder go on after each. */
  advance(ms: number): Promise<void>
  timers(): number
}

/** Lets everything that waits on a settled Promise run. */
export const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

export function fakeClock(): FakeClock {
  let now = 0
  let timers: { at: number; fn: () => void }[] = []
  const at = (time: number, fn: () => void) => {
    const timer = { at: time, fn }
    timers.push(timer)
    return () => void (timers = timers.filter((t) => t !== timer))
  }
  return {
    now: () => now,
    after: (ms, fn) => at(now + ms, fn),
    timers: () => timers.length,
    async advance(ms) {
      const end = now + ms
      for (;;) {
        const due = timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0]
        if (!due) break
        timers = timers.filter((t) => t !== due)
        now = due.at
        due.fn()
        await flush()
      }
      now = end
      await flush()
    },
  }
}

export const json = (body: unknown, status = 200): RawReply => ({ status, contentType: 'application/json', body: JSON.stringify(body) })
export const answer = (to: RequestEnvelope, reply: ShcDispatchReply): RawReply => json(replyEnvelope(to, reply))
export const nearest = (request: ShcDispatchRequest): ShcDispatchReply => getStrategy('shcDispatch', 'nearest-job')({ correlationId: '', decisionPoint: 'shcDispatch', version: 2, t: 0, payload: request }, null as never) as ShcDispatchReply

/** A call as the service sees it. */
export interface Sent extends TransportEvents {
  envelope: RequestEnvelope
  aborted: boolean
}

/** Answers with `reply` at once; a call for which it returns null is left to the test, in `sent`. */
export function service(reply: (envelope: RequestEnvelope, n: number) => RawReply | null): { transport: Transport; sent: Sent[] } {
  const sent: Sent[] = []
  const transport: Transport = (envelope, on) => {
    const call: Sent = { envelope, aborted: false, ...on }
    sent.push(call)
    const raw = reply(envelope, sent.length)
    if (raw) on.reply(raw)
    return () => void (call.aborted = true)
  }
  return { transport, sent }
}

export const recorder = (options: Partial<RecorderOptions> & Pick<RecorderOptions, 'config' | 'transport'>): Recorder => createRecorder({ runId: 'run-1', source: 'test', clock: fakeClock(), ...options })

/**
 * Declines until two jobs are open, so that both carriers of `shc-1sts-2shc-1wtp` are asked about the same two in one batch, and
 * leaves that batch to the test. `later` answers what comes after it.
 */
export function pairOfCalls(later: (envelope: RequestEnvelope) => RawReply | null = (e) => answer(e, nearest(e.request))) {
  let batch: number | null = null
  const s = service((e) => {
    if (batch !== null && e.order.batch > batch) return later(e)
    if (e.request.jobs.length < 2) return answer(e, { jobId: null })
    batch = e.order.batch
    return null
  })
  return { ...s, open: () => s.sent.filter((c) => c.envelope.order.batch === batch) }
}
