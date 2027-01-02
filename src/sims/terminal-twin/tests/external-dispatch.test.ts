/** Recording a run with outside shuttle decisions (#666): batches, deadlines, races, stale answers, stop and restore. */
import { describe, expect, it } from 'vitest'
import { createSimulation, type ShcDispatchReply } from '../engine'
import type { CallRecord, Recorder } from '../external/recorder'
import { answer, fakeClock, flush, json, nearest, pairOfCalls, recorder, scenario, service } from './external-harness'

const TWO_SHCS = 'shc-1sts-2shc-1wtp'
const byId = (r: Recorder, id: string): CallRecord => r.bundle().calls.find((c) => c.correlationId === id)!
const handlers = (r: Recorder) => r.sim.kpiReport().handlers.shcDispatch
const clean = (r: Recorder) => {
  expect(r.sim.firstError).toBeNull()
  expect(r.sim.invariantReport().violations).toEqual([])
}

describe('the engine without a host', () => {
  it('stops at an external request, awaits nothing, and takes one answer only', async () => {
    const sim = createSimulation(scenario(TWO_SHCS), {}, { asyncMode: 'pause', externalDecisions: ['shcDispatch'] })
    expect((await sim.runUntilAsync()).reason).toBe('waiting-for-decision')
    const [{ message }] = sim.pendingExternalDecisions()
    sim.settleExternalDecision(message.correlationId, { reply: { jobId: null } })
    expect(sim.pendingExternalDecisions()).toEqual([])
    expect(() => sim.settleExternalDecision(message.correlationId, { reply: { jobId: null } })).toThrow(/No external decision/)
  })

  it('takes no handler for a point the host answers, and stops on an answer outside the offer', () => {
    const options = { asyncMode: 'pause', externalDecisions: ['shcDispatch'] } as const
    expect(() => createSimulation(scenario(TWO_SHCS), { shcDispatch: () => ({ jobId: null }) }, options)).toThrow(/takes no handler/)
    const sim = createSimulation(scenario(TWO_SHCS), {}, options)
    sim.runUntil()
    sim.settleExternalDecision(sim.pendingExternalDecisions()[0].message.correlationId, { reply: { jobId: 'J99' } })
    sim.runUntil()
    expect(sim.firstError?.message).toMatch(/J99 was not offered/)
  })
})

describe('one batch, two carriers, two jobs', () => {
  /** A is sent before B. Both are offered J1 and J2; the fallback (oldest job) picks J1. */
  async function start(later?: Parameters<typeof pairOfCalls>[0]) {
    const clock = fakeClock()
    const s = pairOfCalls(later)
    const r = recorder({ config: scenario(TWO_SHCS, { strategy: 'nearest-job', fallbackStrategy: 'oldest-job', timeoutMs: 100 }), transport: s.transport, clock })
    const ended = r.run()
    await flush()
    const [a, b] = s.open()
    expect(a.envelope.request.jobs.map((j) => j.jobId)).toEqual(['J1', 'J2'])
    expect(b.envelope.request.jobs.map((j) => j.jobId)).toEqual(['J1', 'J2'])
    expect([a, b].map((c) => c.envelope.order.index)).toEqual([0, 1])
    expect(a.envelope.order.requestSeq).toBeLessThan(b.envelope.order.requestSeq)
    return { clock, r, ended, a, b, sent: s.sent, idA: a.envelope.correlationId, idB: b.envelope.correlationId }
  }

  it('A times out and falls back to J1; B, who was first, finds J1 taken and gets J2', async () => {
    const { clock, r, ended, a, b, idA, idB, sent } = await start((e) => answer(e, nearest(e.request)))
    const frozenAt = r.sim.now
    await clock.advance(20)
    b.reply(answer(b.envelope, { jobId: 'J1' }))
    await flush()
    expect(clock.timers()).toBe(1) // B is settled: its timer is gone, though A comes first
    expect(r.sim.now).toBe(frozenAt)
    expect(r.sim.query.shc(b.envelope.request.shcId).jobId).toBeNull() // not applied yet
    await clock.advance(80)
    expect(a.aborted).toBe(true)
    await clock.advance(20)
    a.reply(answer(a.envelope, { jobId: 'J2' })) // at 120 ms: too late
    await ended

    expect(byId(r, idA)).toMatchObject({ outcome: { kind: 'timeout', timeoutMs: 100 }, consequence: { answeredBy: 'fallback:oldest-job', result: 'assigned', jobIds: ['J1'], appliedAtS: frozenAt } })
    const again = byId(r, idB).consequence.askedAgainAs as string
    expect(byId(r, idB)).toMatchObject({ outcome: { kind: 'reply' }, consequence: { answeredBy: 'external', result: 'stale', staleReason: 'job-taken', appliedAtS: frozenAt } })
    expect(byId(r, again)).toMatchObject({ simTimeS: frozenAt, equipment: b.envelope.request.shcId, request: { jobs: [{ jobId: 'J2' }] }, consequence: { result: 'assigned', jobIds: ['J2'] } })
    expect(handlers(r)).toMatchObject({ timeouts: 1, fallbacks: 1, errors: 0, pending: 0 })
    expect(new Set(sent.map((c) => c.envelope.correlationId)).size).toBe(sent.length)
    expect(r.sim.eventLog().filter((e) => e.type === 'ShcJobAssigned' && e.payload.jobId === 'J1')).toHaveLength(1)
    const { arrivals } = r.bundle().diagnostics
    expect(arrivals.filter((x) => x.as === 'late')).toEqual([{ correlationId: idA, afterMs: 120, as: 'late' }])
    clean(r)
  })

  it('both time out and fall back to J1: the second fallback is stale too, and its carrier asks again', async () => {
    const { clock, r, ended, idA, idB } = await start()
    await clock.advance(100)
    await ended
    expect(byId(r, idA).consequence).toMatchObject({ answeredBy: 'fallback:oldest-job', result: 'assigned', jobIds: ['J1'] })
    expect(byId(r, idB).consequence).toMatchObject({ answeredBy: 'fallback:oldest-job', result: 'stale', staleReason: 'job-taken' })
    expect(byId(r, byId(r, idB).consequence.askedAgainAs as string)).toMatchObject({ request: { jobs: [{ jobId: 'J2' }] } })
    expect(handlers(r)).toMatchObject({ timeouts: 2, fallbacks: 2 })
    clean(r)
  })

  it.each(['job-taken', 'no-access'] as const)('a carrier whose only job is gone (%s) waits instead of asking again', (reason) => {
    const sim = createSimulation(scenario(TWO_SHCS), {}, { asyncMode: 'pause', externalDecisions: ['shcDispatch'] })
    sim.runUntil()
    const [{ message }] = sim.pendingExternalDecisions()
    const { jobs, shcId } = message.payload as { shcId: string; jobs: { jobId: string }[] }
    expect(jobs).toHaveLength(1)
    const snapshot = sim.snapshot()
    const job = snapshot.state.shcJobs[jobs[0].jobId]
    if (reason === 'job-taken') job.shcId = Object.keys(snapshot.state.shcs).find((id) => id !== shcId) as string
    else job.padWait = 'another request'
    sim.restore(snapshot)
    sim.settleExternalDecision(message.correlationId, { reply: { jobId: jobs[0].jobId } })
    sim.step()
    sim.step()
    expect(sim.eventLog().find((e) => e.type === 'ShcDispatchStale')?.payload).toMatchObject({ shcId, reason, next: 'wait' })
    expect(sim.pendingExternalDecisions().filter((p) => (p.message.payload as { shcId: string }).shcId === shcId)).toEqual([])
    expect(sim.query.shc(shcId).jobId).toBeNull()
  })

  it('a stop while the answers go in finishes the batch: the checkpoint is whole and goes on to the same end', async () => {
    const whole = await start()
    for (const c of [whole.a, whole.b]) c.reply(answer(c.envelope, { jobId: 'J1' }))
    await whole.ended
    const { r, ended, a, b } = await start()
    const off = r.sim.subscribe(() => r.stop(), { types: ['DecisionResolved'] })
    for (const c of [a, b]) c.reply(answer(c.envelope, { jobId: 'J1' }))
    expect(await ended).toBe('stopped')
    off()
    const checkpoint = JSON.parse(JSON.stringify(r.checkpoint()))
    expect(checkpoint.open).toBeNull()
    r.restore(checkpoint)
    expect(await r.run()).toBe('ended')
    expect(r.bundle().calls).toEqual(whole.r.bundle().calls)
    expect(r.sim.eventLogHash()).toBe(whole.r.sim.eventLogHash())
    clean(r)
  })

  it('applies in request order whatever the order of arrival', async () => {
    const runs = await Promise.all(
      [false, true].map(async (reversed) => {
        const { r, ended, a, b } = await start()
        for (const c of reversed ? [b, a] : [a, b]) c.reply(answer(c.envelope, { jobId: 'J1' }))
        await ended
        clean(r)
        return r
      }),
    )
    expect(runs[1].sim.eventLogHash()).toBe(runs[0].sim.eventLogHash())
    expect(runs[1].bundle().calls).toEqual(runs[0].bundle().calls)
    expect(runs[1].bundle().diagnostics.arrivals).not.toEqual(runs[0].bundle().diagnostics.arrivals)
  })

  it('an answer exactly on the deadline is too late, before or after the timer', async () => {
    for (const early of [true, false]) {
      const { clock, r, ended, a, b, idA } = await start()
      b.reply(answer(b.envelope, { jobId: 'J2' }))
      if (early) {
        const now = clock.now() + 100
        clock.now = () => now // the time has come, the timer has not fired
      } else await clock.advance(100)
      a.reply(answer(a.envelope, { jobId: 'J1' }))
      await ended
      expect(byId(r, idA).outcome).toEqual({ kind: 'timeout', timeoutMs: 100 })
      expect(a.aborted).toBe(true)
      expect(handlers(r)).toMatchObject({ timeouts: 1, fallbacks: 1 })
    }
  })

  it('a second answer changes nothing and is counted', async () => {
    const { r, ended, a, b, idA } = await start()
    a.reply(answer(a.envelope, { jobId: 'J2' }))
    a.reply(answer(a.envelope, { jobId: 'J1' }))
    b.reply(answer(b.envelope, { jobId: 'J1' }))
    await ended
    expect(byId(r, idA).consequence.jobIds).toEqual(['J2'])
    expect(r.bundle().diagnostics.arrivals.filter((x) => x.as === 'duplicate')).toHaveLength(1)
    clean(r)
  })

  it('each kind of bad answer falls back once', async () => {
    const bad: [string, (c: Awaited<ReturnType<typeof start>>['a']) => void][] = [
      ['malformed-json', (c) => c.reply({ status: 200, contentType: 'application/json', body: '{' })],
      ['job-not-offered', (c) => c.reply(answer(c.envelope, { jobId: 'J9' }))],
      ['twin-not-offered', (c) => c.reply(answer(c.envelope, { jobId: 'J1', twinCarry: true }))],
      ['identity-mismatch', (c) => c.reply(answer({ ...c.envelope, branchId: 'other' }, { jobId: 'J1' }))],
      ['http-status', (c) => c.reply(json({}, 503))],
      ['connection-failed', (c) => c.failure('connection-failed', 'ECONNRESET')],
    ]
    for (const [code, send] of bad) {
      const { r, ended, a, b, idA } = await start()
      send(a)
      b.reply(answer(b.envelope, { jobId: 'J2' }))
      await ended
      expect(byId(r, idA)).toMatchObject({ outcome: { kind: 'failure', code }, consequence: { answeredBy: 'fallback:oldest-job', jobIds: ['J1'] } })
      expect(handlers(r)).toMatchObject({ errors: 1, timeouts: 0, fallbacks: 1 })
      clean(r)
    }
  })

  it('stop gives up on open calls, and nothing they say later counts', async () => {
    const { clock, r, ended, a, b } = await start()
    b.reply(answer(b.envelope, { jobId: 'J2' }))
    r.stop()
    expect(await ended).toBe('stopped')
    expect([a.aborted, clock.timers()]).toEqual([true, 0])
    const before = r.sim.eventLog().length
    a.reply(answer(a.envelope, { jobId: 'J1' }))
    a.failure('connection-failed', 'ECONNRESET')
    await clock.advance(1000)
    expect(r.sim.eventLog().length).toBe(before)
    expect(() => r.bundle()).toThrow(/not come to its end/)
    await expect(r.run()).rejects.toThrow(/restore a checkpoint/)
  })

  it('restore sends only what has no answer, and the old call cannot answer the new one', async () => {
    const { clock, r, ended, a, b, idA, idB, sent } = await start()
    b.reply(answer(b.envelope, { jobId: 'J2' }))
    const checkpoint = JSON.parse(JSON.stringify(r.checkpoint()))
    await clock.advance(50)
    r.restore(checkpoint)
    expect(await ended).toBe('stopped')
    const sentBefore = sent.length
    const resumed = r.run()
    await flush()
    expect(sent.slice(sentBefore).map((c) => c.envelope)).toEqual([a.envelope]) // the same question, B not again
    const newA = sent[sentBefore]
    a.reply(answer(a.envelope, { jobId: 'J2' }))
    a.failure('connection-failed', 'ECONNRESET')
    await clock.advance(60) // past the old deadline, not the new one
    expect(r.sim.query.shcs().every((s) => s.jobId === null)).toBe(true)
    expect(clock.timers()).toBe(1)
    newA.reply(answer(newA.envelope, { jobId: 'J1' }))
    expect(await resumed).toBe('ended')
    expect(byId(r, idA).consequence.jobIds).toEqual(['J1'])
    expect(byId(r, idB).consequence.jobIds).toEqual(['J2'])
    expect(handlers(r)).toMatchObject({ timeouts: 0, fallbacks: 0, lateReplies: 0 })
    clean(r)

    // the same as a run nobody interrupted, and the same again in a new process
    const whole = await start()
    for (const c of [whole.a, whole.b]) c.reply(answer(c.envelope, { jobId: c === whole.a ? 'J1' : 'J2' }))
    await whole.ended
    expect(r.sim.eventLogHash()).toBe(whole.r.sim.eventLogHash())
    expect(r.bundle().events).toEqual(whole.r.bundle().events)
    const other = service((e) => answer(e, e.correlationId === idA ? { jobId: 'J1' } : nearest(e.request)))
    const fresh = recorder({ config: checkpoint.snapshot.config, transport: other.transport })
    fresh.restore(checkpoint, { branchId: 'second' })
    await fresh.run()
    expect(new Set(other.sent.map((c) => c.envelope.branchId))).toEqual(new Set(['second']))
    expect(fresh.sim.eventLogHash()).toBe(r.sim.eventLogHash())
    expect(byId(fresh, idB).branchId).toBe('main')
  })

  it('a branch that went on cannot be asked again from before: the second way needs its own name', async () => {
    const { r, ended, a, b } = await start()
    const checkpoint = r.checkpoint()
    for (const c of [a, b]) c.reply(answer(c.envelope, { jobId: c === a ? 'J1' : 'J2' }))
    await ended
    expect(() => r.restore(checkpoint)).toThrow(/another branchId/)
    r.restore(checkpoint, { branchId: 'b' })
    expect(r.sim.now).toBe(checkpoint.snapshot.state.now)
  })

  it('the name of a branch is compared whole, and with its run', async () => {
    const { r, ended, a, b } = await start()
    const checkpoint = r.checkpoint()
    for (const c of [a, b]) c.reply(answer(c.envelope, { jobId: c === a ? 'J1' : 'J2' }))
    await ended
    const end = r.checkpoint()
    // "main 2" is not "main"
    r.restore(checkpoint, { branchId: 'main 2' })
    const second = r.run()
    await flush()
    r.stop()
    await second
    r.restore(end)
    // calls made as "main" do not make the same calls of "main 2" known
    expect(() => r.restore(end, { branchId: 'main 2' })).toThrow(/another branchId/)
    // another run may use the same names
    const otherRun = { ...checkpoint, runId: 'run-2' }
    r.restore(otherRun)
    r.restore(otherRun)
    expect(() => r.restore(checkpoint)).toThrow(/another branchId/)
  })

  it('a stop from inside the transport sends nothing more and leaves nothing open', async () => {
    const clock = fakeClock()
    let aborted = 0
    let sent = 0
    const r = recorder({
      config: scenario(TWO_SHCS),
      clock,
      transport: () => {
        sent++
        r.stop()
        return () => void aborted++
      },
    })
    expect(await r.run()).toBe('stopped')
    expect([sent, aborted, clock.timers()]).toEqual([1, 1, 0])
  })

  it('a transport that throws ends the recording and leaves nothing open', async () => {
    const clock = fakeClock()
    const s = pairOfCalls()
    const transport: typeof s.transport = (envelope, on) => {
      const giveUp = s.transport(envelope, on)
      if (s.open().length === 2) throw new Error('broken transport')
      return giveUp
    }
    const r = recorder({ config: scenario(TWO_SHCS), clock, transport })
    await expect(r.run()).rejects.toThrow('broken transport')
    expect([s.open()[0].aborted, clock.timers()]).toEqual([true, 0])
    await expect(r.run()).rejects.toThrow(/restore a checkpoint/)
  })

  it('a stop after the end keeps the run', async () => {
    const r = recorder({ config: scenario(TWO_SHCS), transport: service((e) => answer(e, nearest(e.request))).transport })
    expect(await r.run()).toBe('ended')
    r.stop()
    expect(r.bundle().result.stopReason).toBe('ended')
  })

  it('refuses a checkpoint of another run', async () => {
    const { r } = await start()
    const other = recorder({ config: scenario(TWO_SHCS), seed: 7, transport: service(() => null).transport })
    expect(() => other.restore(r.checkpoint())).toThrow(/another scenario/)
  })
})

describe('twins', () => {
  const CONFIG = scenario('twin-discharge-shc', { strategy: 'nearest-job' })
  const run = async (choose: (jobs: { jobId: string; twin?: { jobId: string } }[], n: number) => ShcDispatchReply) => {
    const { transport, sent } = service((e, n) => answer(e, choose(e.request.jobs, n)))
    const r = recorder({ config: CONFIG, transport })
    expect(await r.run()).toBe('ended')
    clean(r)
    return { r, sent }
  }

  it('takes exactly the pair on offer, or the named box alone', async () => {
    const pair = await run(([job]) => ({ jobId: job.jobId }))
    const offered = pair.sent[0].envelope.request.jobs[0]
    expect(pair.r.bundle().calls[0].consequence.jobIds).toEqual([offered.jobId, offered.twin?.jobId])
    const named = await run(([job]) => ({ jobId: job.jobId, ...(job.twin ? { twinCarry: true } : {}) }))
    expect(named.r.bundle().calls[0].consequence.jobIds).toEqual([offered.jobId, offered.twin?.jobId])
    const alone = await run(([job]) => ({ jobId: job.jobId, twinCarry: false }))
    expect(alone.r.bundle().calls[0].consequence.jobIds).toEqual([offered.jobId])
    expect(alone.sent.length).toBeGreaterThan(pair.sent.length)
  })

  it('a pair that is broken meanwhile is not taken by halves, and no other partner stands in', () => {
    const sim = createSimulation(CONFIG, {}, { asyncMode: 'pause', externalDecisions: ['shcDispatch'] })
    sim.runUntil()
    const [{ message }] = sim.pendingExternalDecisions()
    const { jobs, shcId } = message.payload as { shcId: string; jobs: { jobId: string; twin: { jobId: string } }[] }
    const [fore] = jobs
    // the second box goes to the other carrier while this answer is under way
    const snapshot = sim.snapshot()
    const rival = Object.keys(snapshot.state.shcs).find((id) => id !== shcId) as string
    snapshot.state.shcJobs[fore.twin.jobId].shcId = rival
    sim.restore(snapshot)
    sim.settleExternalDecision(message.correlationId, { reply: { jobId: fore.jobId } })
    sim.step()
    sim.step()
    const stale = sim.eventLog().find((e) => e.type === 'ShcDispatchStale')
    expect(stale?.payload).toEqual({ shcId, correlationId: message.correlationId, jobId: fore.jobId, twinJobId: fore.twin.jobId, reason: 'pair-broken', next: 'ask-again' })
    expect(sim.query.shc(shcId).jobId).toBeNull()
    expect(sim.query.shcJobs().find((j) => j.id === fore.jobId)?.shcId).toBeNull()
  })
})

it('a decline is a decision, not a failure: the carrier parks and is asked again later', async () => {
  const { transport } = service((e, n) => answer(e, n <= 3 ? { jobId: null } : nearest(e.request)))
  const r = recorder({ config: scenario(TWO_SHCS), transport })
  expect(await r.run()).toBe('ended')
  expect(r.bundle().calls.slice(0, 3).map((c) => c.consequence)).toEqual(Array.from({ length: 3 }, () => expect.objectContaining({ result: 'declined', answeredBy: 'external', choice: { jobId: null } })))
  expect(handlers(r)).toMatchObject({ fallbacks: 0, errors: 0 })
  clean(r)
})

it('a service that always declines does not hang the run', async () => {
  const { transport, sent } = service((e) => answer(e, { jobId: null }))
  const r = recorder({ config: scenario(TWO_SHCS), transport })
  expect(await r.run()).toBe('ended')
  expect(sent.length).toBeLessThan(200)
})

it('settings that do not fit are refused', () => {
  const { transport } = service(() => null)
  expect(() => recorder({ config: scenario(TWO_SHCS, { latency: { errorPct: 5 } }), transport })).toThrow(/injected latency/)
  for (const timeoutMs of [0, Infinity, NaN, 1e9]) expect(() => recorder({ config: scenario(TWO_SHCS, { timeoutMs }), transport })).toThrow(/timeout/)
})
