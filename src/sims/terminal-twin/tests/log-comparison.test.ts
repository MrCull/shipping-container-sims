/** #660: two event-log exports: what is refused, the first raw difference (that of `tt:diff`) and the first different choice. */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { runDiffCli } from '../cli/diffCli'
import { createSimulation, eventLogJson, type EngineEvent } from '../engine'
import { LogFileError, MAX_LOG_BYTES, MAX_LOG_DEPTH, parseLog } from '../modules/eventLogFile'
import { compareDecisions, compareLogs } from '../modules/logComparison'
import { fixtures } from '../scenario/fixtures'
import type { ScenarioConfig } from '../scenario/types'
import { answerLogRequest } from '../worker/logCompare'

/* eslint-disable @typescript-eslint/no-explicit-any -- the tests bend events in ways the types do not allow */
type Loose = any

function exported(name: string, change: (c: ScenarioConfig) => void = () => {}): string {
  const config = structuredClone(fixtures[name])
  change(config)
  const sim = createSimulation(config, {}, { asyncMode: 'pause' })
  sim.runUntil({})
  return eventLogJson(sim)
}
const SHUTTLES = exported('shc-paired-dual-cycle', (c) => (c.decisions!.points!.shcDispatch = { strategy: 'chained-nearest' }))
const log = (): Loose[] => JSON.parse(SHUTTLES)

/** The nth decision of a point: its events in a log. */
function decision(events: Loose[], point: string, n = 0): { asked: Loose; answered: Loose } {
  const asked = events.filter((e) => e.type === 'DecisionRequested' && e.payload.decisionPoint === point)[n]
  return { asked, answered: events.find((e) => e.type === 'DecisionResolved' && e.payload.correlationId === asked.payload.correlationId) }
}
const reversedKeys = (v: Loose): Loose =>
  Array.isArray(v) ? v.map(reversedKeys) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, reversedKeys(x)])) : v
/** Compares the log with a bent copy, after both went through the reader as files do. */
function against(bend: (events: Loose[]) => Loose[] | void, base = log()) {
  const other = structuredClone(base)
  const bent = bend(other) ?? other
  return compareLogs(parseLog(JSON.stringify(base)), parseLog(JSON.stringify(bent)))
}
const renumber = (events: Loose[]): Loose[] => events.map((e, seq) => ({ ...e, seq }))

describe('reading an export', () => {
  const faultOf = (bend: (events: Loose[]) => Loose): string => {
    const events = log().slice(0, 400)
    const bent = bend(events) ?? events
    try {
      parseLog(typeof bent === 'string' ? bent : JSON.stringify(bent))
      return 'fine'
    } catch (err) {
      return (err as LogFileError).message
    }
  }

  it('takes what the engine exports, with failures, trucks and a pre-filled yard too', () => {
    const slow = exported('shc-paired-dual-cycle', (c) => (c.decisions!.points!.shcDispatch = { strategy: 'chained-nearest', latency: { delay: { kind: 'fixed', ms: 10 }, errorPct: 20, timeoutPct: 20 } }))
    const failures = (JSON.parse(slow) as Loose[]).filter((e) => e.type === 'DecisionFailed')
    expect(failures.length).toBeGreaterThan(0)
    for (const text of [SHUTTLES, slow, exported('yard-grouped'), exported('truck-attendance')]) expect(parseLog(text)).toHaveLength(JSON.parse(text).length)
  })

  it('names the event and the field that is wrong', () => {
    expect(faultOf(() => {})).toBe('fine')
    expect(faultOf(() => '{')).toBe('json')
    expect(faultOf(() => '{}')).toBe('notArray')
    expect(faultOf((e) => { e[4] = null })).toBe('notObject, event 5')
    expect(faultOf((e) => { e[4].id = 'x' })).toBe('field, event 5, id')
    expect(faultOf((e) => { e[4].seq = -1 })).toBe('field, event 5, seq')
    expect(faultOf((e) => JSON.stringify(e).replace('"t":0', '"t":1e999'))).toBe('field, event 1, t')
    expect(faultOf((e) => { e[4].type = '' })).toBe('field, event 5, type')
    expect(faultOf((e) => { e[4].causedBy = 1.5 })).toBe('field, event 5, causedBy')
    expect(faultOf((e) => { e[4].subjects = { equipment: [1] } })).toBe('field, event 5, subjects.equipment')
    expect(faultOf((e) => { e[4].payload = [] })).toBe('field, event 5, payload')
    expect(faultOf((e) => { e[5].seq = e[4].seq })).toBe('seqOrder, event 6')
    expect(faultOf((e) => { e[300].t = 0 })).toBe('timeOrder, event 301')
  })

  it('refuses a decision that is not whole, a null answer being whole', () => {
    const bend = (change: (d: { asked: Loose; answered: Loose }) => void, point = 'shcDispatch') => faultOf((e) => change(decision(e, point))).replace(/event \d+/, 'event')
    expect(bend((d) => { d.answered.payload.reply.jobId = null })).toBe('fine')
    expect(bend((d) => { delete d.answered.payload.reply.jobId })).toBe('field, event, payload.reply.jobId')
    expect(bend((d) => { d.answered.payload.reply.twinCarry = 1 })).toBe('field, event, payload.reply.twinCarry')
    expect(bend((d) => { delete d.answered.payload.reply.wtpPadId }, 'wtpPadSelection')).toBe('field, event, payload.reply.wtpPadId')
    expect(bend((d) => { delete d.answered.payload.reply.slotId }, 'yardAllocation')).toBe('field, event, payload.reply.slotId')
    expect(bend((d) => { d.asked.payload.request.jobs = [{}] })).toBe('field, event, payload.request.jobs')
    expect(bend((d) => { d.answered.payload.request = { ...d.answered.payload.request, x: 1 } })).toBe('unlike, event, request')
    expect(bend((d) => { d.answered.payload.version++ })).toBe('unlike, event, version')
    expect(bend((d) => { d.answered.payload.outcome = 'fallback' })).toBe('unlike, event, outcome')
    expect(bend((d) => { d.answered.payload.correlationId = 'nobody' })).toBe('notAsked, event, nobody')
    const fails = (fallback: string) => faultOf((e) => {
      const { answered } = decision(e, 'shcDispatch')
      const { correlationId, decisionPoint } = answered.payload
      Object.assign(answered.payload, { outcome: 'fallback', handler: 'fallback:x' })
      e.splice(e.indexOf(answered), 0, { ...answered, type: 'DecisionFailed', payload: { correlationId, decisionPoint, failure: 'error', message: '', fallback } })
      return renumber(e)
    })
    expect(fails('fallback:x')).toBe('fine')
    expect(fails('fallback:y')).toMatch(/^unlike, event \d+, handler$/)
    expect(faultOf((e) => { const [x, y] = [decision(e, 'shcDispatch'), decision(e, 'shcDispatch', 1)]; y.asked.payload.correlationId = x.asked.payload.correlationId })).toMatch(/askedTwice/)
  })

  it('takes a nesting of the limit and no deeper', () => {
    // the list, the event, its payload and then the arrays
    const nested = (levels: number) => faultOf((e) => JSON.stringify(e).replace('"payload":{', `"payload":{"x":${'['.repeat(levels)}${']'.repeat(levels)},`))
    expect(nested(MAX_LOG_DEPTH - 3)).toBe('fine')
    expect(nested(MAX_LOG_DEPTH - 2)).toBe('depth, event 1')
    expect(nested(100_000)).toBe('depth, event 1')
  })

  it('takes a file of exactly the limit, and never reads one that is a byte larger', async () => {
    const text = SHUTTLES + ' '.repeat(MAX_LOG_BYTES - Buffer.byteLength(SHUTTLES))
    const file = new File([text], 'a.json')
    expect(file.size).toBe(MAX_LOG_BYTES)
    expect(await answerLogRequest({ a: file, b: file })).toMatchObject({ ok: true, comparison: { raw: null } })
    expect(await answerLogRequest({ a: { name: 'a', size: 1, text: () => Promise.reject(new Error('gone')) }, b: file })).toMatchObject({ refusal: { side: 'a', fault: 'read' } })
    const read = vi.fn()
    const large = { name: 'b.json', size: MAX_LOG_BYTES + 1, text: read }
    expect(await answerLogRequest({ a: file, b: large })).toEqual({ ok: false, refusal: { side: 'b', fault: 'size', event: null, field: null } })
    expect(read).not.toHaveBeenCalled()
  })
})

describe('the first raw difference', () => {
  it('is that of tt:diff, with up to three events on either side', () => {
    const other = exported('shc-paired-dual-cycle')
    const { raw } = compareLogs(parseLog(SHUTTLES), parseLog(other))
    const dir = mkdtempSync(join(tmpdir(), 'tt-log-'))
    try {
      const files = [SHUTTLES, other].map((text, i) => {
        const file = join(dir, `${i}.json`)
        writeFileSync(file, text)
        return file
      })
      const lines: string[] = []
      expect(runDiffCli(files, (l) => lines.push(l))).toBe(1)
      const said = lines.join('\n')
      expect(said).toContain(`First divergence at seq ${raw!.a!.seq} (after ${raw!.common} identical events)`)
      expect(said).toContain(`Differing fields: ${raw!.paths.shown.join(', ')}`)
    } finally {
      rmSync(dir, { recursive: true })
    }
    expect([raw!.before.length, raw!.afterA.length, raw!.afterB.length]).toEqual([3, 3, 3])
  })

  it('says which log is the start of the other', () => {
    const { raw, decisions } = against((e) => e.slice(0, 100))
    expect(raw).toMatchObject({ common: 100, a: { seq: 100 }, b: null })
    expect(decisions).toMatchObject({ kind: 'boundary', why: 'ended', b: null })
  })

  it('keeps the texts short, whatever is in the file', () => {
    const { raw } = against((e) => { e.find((x) => x.type === 'StsGrounded').payload = Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`k${i}`, 'x'.repeat(999)])) })
    expect(raw!.paths.shown.length + raw!.paths.more).toBeGreaterThan(500)
    expect(JSON.stringify(raw).length).toBeLessThan(10_000)
  })
})

describe('the first different choice', () => {
  it('finds none in identical logs', () => {
    const { raw, decisions } = against(() => {})
    expect(raw).toBeNull()
    expect(decisions).toMatchObject({ kind: 'same', asides: [] })
    expect(decisions.compared).toBeGreaterThan(50)
  })

  it('takes a measured waiting time, a name, an ID or the order of keys for what they are', () => {
    const wall = against((e) => { decision(e, 'shcDispatch').answered.payload.wallLatencyMs = 12 })
    expect(wall).toMatchObject({ raw: null, decisions: { kind: 'same', asides: ['wall'] } })
    const name = against((e) => { decision(e, 'shcDispatch').answered.payload.handler = 'strategy:other' })
    expect(name.raw!.paths.shown).toEqual(['payload.handler'])
    expect(name.decisions).toMatchObject({ kind: 'same', asides: ['handler'] })
    const ids = against((e) => e.map((x) => ({ ...x, id: x.id + 1000, causedBy: x.causedBy === null ? null : x.causedBy + 1000 })))
    expect(ids.decisions).toMatchObject({ kind: 'same', asides: ['ids'] })
    const keys = against((e) => { const d = decision(e, 'shcDispatch'); for (const x of [d.asked, d.answered]) x.payload.request = reversedKeys(x.payload.request) })
    expect(keys.raw!.paths).toEqual({ shown: [], more: 0 })
    expect(keys.decisions).toMatchObject({ kind: 'same', asides: ['order'] })
    const both = against((e) => { const { answered } = decision(e, 'shcDispatch'); answered.payload.handler = 'strategy:other'; answered.payload.request = reversedKeys(answered.payload.request) })
    expect(both.decisions.asides.sort()).toEqual(['handler', 'order'])
  })

  it.each([
    ['wtpPadSelection', 'wtpPadId', 'pad', 'padId'],
    ['yardAllocation', 'slotId', 'slot', 'slotId'],
    ['shcDispatch', 'jobId', 'job', 'jobId'],
  ])('shows another answer to the same %s request', (point, field, kind, key) => {
    const { decisions } = against((e) => { decision(e, point, 2).answered.payload.reply[field] = null })
    expect(decisions).toMatchObject({ kind: 'different', point, choiceB: { kind, [key]: null }, lastDecision: {} })
    expect((decisions as Loose).choiceA[key]).toBeTruthy()
  })

  it('counts a second box on offer that is left behind, though the job is the same, and only where one is on offer', () => {
    const withOffer = (offer: boolean): Loose[] => {
      const events = log()
      const d = decision(events, 'shcDispatch', 1)
      if (offer) for (const x of [d.asked, d.answered]) for (const j of x.payload.request.jobs) j.twin = { jobId: 'J2', containerId: 'AFT1' }
      return events
    }
    const leave = (e: Loose[]) => { decision(e, 'shcDispatch', 1).answered.payload.reply.twinCarry = false }
    expect(against(leave, withOffer(true)).decisions).toMatchObject({ kind: 'different', choiceA: { twin: { containerId: 'AFT1', taken: true } }, choiceB: { twin: { taken: false } } })
    expect(against(leave, withOffer(false)).decisions).toMatchObject({ kind: 'same', asides: ['reply'] })
    expect(against((e) => { decision(e, 'shcDispatch', 1).answered.payload.reply.twinCarry = true }, withOffer(true)).decisions).toMatchObject({ kind: 'same', asides: ['reply'] })
  })

  it('stops where the question is another one: changed data, or the same jobs in another order', () => {
    const edit = (change: (request: Loose) => void, n: number) => against((e) => { const d = decision(e, 'shcDispatch', n); for (const x of [d.asked, d.answered]) change(x.payload.request) })
    expect(edit((r) => { r.x += 1 }, 1).decisions).toMatchObject({ kind: 'boundary', why: 'input', paths: { shown: ['payload.request.x'] } })
    expect(edit((r) => { r.extra = null }, 1).decisions).toMatchObject({ kind: 'boundary', why: 'input', paths: { shown: ['payload.request.extra'] } })
    const n = log().filter((e) => e.type === 'DecisionRequested' && e.payload.decisionPoint === 'shcDispatch').findIndex((e) => e.payload.request.jobs.length > 1)
    expect(n).toBeGreaterThanOrEqual(0)
    const swapped = edit((r) => { r.jobs.reverse() }, n).decisions
    expect(swapped).toMatchObject({ kind: 'boundary', why: 'input' })
    expect(swapped.lastEvent).not.toBeNull()
  })

  it('stops at a missing event, a gap, another time, another event and an answer it does not know', () => {
    const at = log().findIndex((e) => e.type === 'StsGrounded')
    const without = (e: Loose[]) => e.filter((_, i) => i !== at)
    expect(against(without).decisions).toMatchObject({ kind: 'boundary', why: 'gap' })
    expect(against((e) => renumber(without(e))).decisions).toMatchObject({ kind: 'boundary', why: 'event' })
    expect(against((e) => e.map((x) => ({ ...x, seq: x.seq + 5 }))).decisions).toMatchObject({ kind: 'boundary', why: 'gap', lastEvent: null })
    expect(against((e) => { for (const x of e.slice(at)) x.t += 0.001 }).decisions).toMatchObject({ kind: 'boundary', why: 'time' })
    expect(against((e) => { e[at].payload.x += 1 }).decisions).toMatchObject({ kind: 'boundary', why: 'event', paths: { shown: ['payload.x'] } })
    expect(against((e) => { decision(e, 'shcDispatch').answered.subjects.equipment = ['X'] }).decisions).toMatchObject({ kind: 'boundary', why: 'event' })
    expect(against((e) => { decision(e, 'stsGroundPosition').answered.payload.reply = { groundPositionId: 'elsewhere' } }).decisions).toMatchObject({ kind: 'boundary', why: 'unsupported' })
  })

  it('pairs by what was asked, not by the correlation ID', () => {
    // the same IDs in a run of another scenario match nothing
    const other = exported('asc-1sts-10-boxes-1block')
    expect(compareLogs(parseLog(SHUTTLES), parseLog(other)).decisions).toMatchObject({ kind: 'boundary', compared: 0, lastDecision: null })
    // other IDs for the same questions match
    const renamed = against((e) => { for (const x of e) if (x.payload.correlationId) x.payload.correlationId += 'z' })
    expect(renamed.decisions).toMatchObject({ kind: 'same', asides: ['ids'] })
  })

  it('takes a failure and its fallback for one answer, and says that it failed', () => {
    const failOne = (e: Loose[], jobId?: null): Loose[] => {
      const d = decision(e, 'shcDispatch', 2)
      const at = e.indexOf(d.answered)
      const { correlationId, decisionPoint } = d.answered.payload
      Object.assign(d.answered.payload, { outcome: 'fallback', handler: 'fallback:oldest-job' })
      if (jobId === null) d.answered.payload.reply = { jobId }
      e.splice(at, 0, { ...d.answered, id: 99_999, type: 'DecisionFailed', payload: { correlationId, decisionPoint, failure: 'error', message: 'boom', fallback: 'fallback:oldest-job' } })
      return renumber(e)
    }
    const same = against((e) => failOne(e)).decisions
    expect(same).toMatchObject({ kind: 'same', failures: [{ side: 'b', point: 'shcDispatch', failure: 'error' }] })
    expect(same.asides).toEqual(expect.arrayContaining(['failure', 'outcome', 'handler']))
    // in the first log only, and in both
    expect(against(() => log(), failOne(log())).decisions).toMatchObject({ kind: 'same', failures: [{ side: 'a' }] })
    expect(against(() => {}, failOne(log())).decisions).toMatchObject({ kind: 'same', failures: [{ side: 'a' }, { side: 'b' }], moreFailures: 0 })
    expect(against((e) => failOne(e, null)).decisions).toMatchObject({ kind: 'different', failures: [{ side: 'b' }], choiceB: { jobId: null } })
  })

  it('says nothing about choices when there was none, and lets a request stand open at the end', () => {
    const start = log().slice(0, 3)
    expect(against(() => {}, start).decisions).toMatchObject({ kind: 'insufficient', compared: 0 })
    const events = log()
    const open = events.slice(0, events.indexOf(decision(events, 'shcDispatch', 3).asked) + 1)
    expect(against(() => {}, open).decisions).toMatchObject({ kind: 'same', open: 1 })
    expect(against(() => {}).decisions).toMatchObject({ open: 0 })
  })

  it('never pairs an answer with that of another request', () => {
    // two requests in a row with the answers swapped
    const line = (seq: number, type: string, payload: Loose) => ({ id: seq, seq, t: 0, type, causedBy: null, subjects: {}, payload })
    const ask = (seq: number, id: string) => line(seq, 'DecisionRequested', { correlationId: id, decisionPoint: 'wtpPadSelection', version: 1, request: { jobId: id, containerId: id } })
    const answer = (seq: number, id: string) => line(seq, 'DecisionResolved', { correlationId: id, decisionPoint: 'wtpPadSelection', version: 1, outcome: 'ok', handler: 'x', request: { jobId: id, containerId: id }, reply: { wtpPadId: 'P1' } })
    const of = (order: string[]) => parseLog(JSON.stringify([ask(0, 'p-1'), ask(1, 'p-2'), ...order.map((id, i) => answer(i + 2, id))])) as EngineEvent[]
    expect(compareDecisions(of(['p-1', 'p-2']), of(['p-2', 'p-1']))).toMatchObject({ kind: 'boundary', why: 'ambiguous' })
  })
})
