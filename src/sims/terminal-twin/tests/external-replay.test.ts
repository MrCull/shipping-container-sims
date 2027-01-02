/** Replaying a recording offline (#666): the same run again, the first difference named, and the checked-in example. */
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { diffEventLogs, strategies } from '../engine'
import { bundleText, runExternalCli } from '../cli/externalCli'
import { parseBundle, type Bundle } from '../external/bundle'
import { compareBundles, replayBundle, valueAt } from '../external/replay'
import { answer, fakeClock, flush, json, nearest, pairOfCalls, recorder, scenario, service } from './external-harness'

// whatever opens a socket in this file fails the test
vi.mock('node:http', () => ({ request: () => { throw new Error('network used') } }))
vi.stubGlobal('fetch', () => { throw new Error('network used') })

/** A run with a timeout, a broken answer, a stale choice and a decline. */
async function troubled() {
  const clock = fakeClock()
  const s = pairOfCalls((e) => (e.order.batch % 3 === 0 ? json({}, 500) : answer(e, nearest(e.request))))
  const r = recorder({ config: scenario('shc-1sts-2shc-1wtp', { strategy: 'nearest-job', timeoutMs: 100 }), transport: s.transport, clock })
  const ended = r.run()
  await flush()
  const [, b] = s.open()
  b.reply(answer(b.envelope, { jobId: 'J1' }))
  await clock.advance(100)
  await ended
  return r
}
async function smooth(config = scenario('shc-paired-dual-cycle'), runId = 'run-1') {
  const r = recorder({ config, runId, transport: service((e) => answer(e, nearest(e.request))).transport })
  await r.run()
  return r
}
const recorded = await troubled()
const text = bundleText(recorded.bundle())
const changed = (change: (b: Bundle) => void): Bundle => {
  const b = parseBundle(text)
  change(b)
  return b
}
const divergence = (change: (b: Bundle) => void) => replayBundle(changed(change)).divergence

describe('replay', () => {
  it('makes a run with failures again, event by event', () => {
    const bundle = parseBundle(text)
    expect(new Set(bundle.calls.map((c) => c.outcome.kind))).toEqual(new Set(['reply', 'timeout', 'failure']))
    expect(new Set(bundle.calls.map((c) => c.consequence.result))).toEqual(new Set(['assigned', 'declined', 'stale']))
    const { sim, divergence: none, calls } = replayBundle(bundle)
    expect(none).toBeNull()
    expect(calls).toEqual(bundle.calls)
    expect(diffEventLogs(recorded.sim.eventLog(), sim.eventLog()).diverged).toBe(false)
  })

  it('makes a run without failures again, also one that stops early', async () => {
    expect(replayBundle(parseBundle(bundleText((await smooth()).bundle()))).divergence).toBeNull()
    const r = recorder({ config: scenario('shc-paired-dual-cycle'), untilS: 900, transport: service((e) => answer(e, nearest(e.request))).transport })
    expect(await r.run()).toBe('condition')
    expect(replayBundle(r.bundle()).divergence).toBeNull()
  })

  it('names the changed field of a request', () => {
    const i = 5
    const { correlationId, equipment, simTimeS } = parseBundle(text).calls[i]
    expect(divergence((b) => void (b.calls[i].request.jobs[0].distanceM += 1))).toMatchObject({ kind: 'request', entry: i + 1, correlationId, equipment, simTimeS, field: 'request.jobs.0.distanceM' })
    // a field that is null is not one that is left out
    expect(divergence((b) => void delete (b.calls[i].request.wtpPads[0] as Partial<Bundle['calls'][0]['request']['wtpPads'][0]>).claimedBy)).toMatchObject({ kind: 'request', field: 'request.wtpPads.0.claimedBy', recorded: undefined })
  })

  it('names the field also when the engine, not the file, asks something else', () => {
    const { correlationId, equipment } = parseBundle(text).calls[5]
    // as if an older engine had recorded it: the question and the event that holds it
    const other = divergence((b) => {
      b.calls[5].request.jobs[0].distanceM += 1
      const i = b.calls[5].requestSeq - b.start.events
      b.events[i] = `${b.events[i].slice(0, -1)}x`
    })
    expect(other).toMatchObject({ kind: 'request', entry: 6, correlationId, equipment, field: 'request.jobs.0.distanceM' })
  })

  it('makes a run again that the engine stopped in the middle of a batch', async () => {
    const { strategies: pads } = strategies.wtpPadSelection
    const original = pads['first-free']
    pads['first-free'] = { ...original, handler: () => ({ wtpPadId: 'nowhere' }) } // the engine throws on a pad it does not know
    try {
      const s = pairOfCalls()
      const config = scenario('shc-1sts-2shc-1wtp')
      const r = recorder({ config: { ...config, decisions: { ...config.decisions, points: { ...config.decisions?.points, wtpPadSelection: { strategy: 'first-free' } } } }, transport: s.transport })
      const ended = r.run()
      await flush()
      const [a, b] = s.open()
      for (const c of [a, b]) c.reply(answer(c.envelope, { jobId: 'J1' }))
      expect(await ended).toBe('failed')
      const bundle = r.bundle()
      expect(bundle.calls.at(-1)).toMatchObject({ correlationId: a.envelope.correlationId, consequence: { result: 'engine-stopped', choice: { jobId: 'J1' } } })
      const { sim, divergence: none } = replayBundle(bundle)
      expect(none).toBeNull()
      expect(sim.firstError).toEqual(r.sim.firstError)
    } finally {
      pads['first-free'] = original
    }
  })

  it('stops at the first of two entries that changed places', () => {
    expect(divergence((b) => void b.calls.splice(4, 2, b.calls[5], b.calls[4]))).toMatchObject({ kind: 'request', entry: 5, field: 'correlationId' })
  })

  it('stops at a changed assignment, and at a changed answer', () => {
    const i = parseBundle(text).calls.findIndex((c) => c.consequence.result === 'assigned')
    expect(divergence((b) => void (b.calls[i].consequence.jobIds = ['J7']))).toMatchObject({ kind: 'consequence', entry: i + 1, field: 'consequence.jobIds.0', recorded: 'J7' })
    const j = parseBundle(text).calls.findIndex((c) => c.outcome.kind === 'reply' && c.consequence.result === 'assigned')
    expect(divergence((b) => void (b.calls[j].outcome = { kind: 'reply', reply: { jobId: null } }))).toMatchObject({ kind: 'consequence', entry: j + 1 })
    expect(divergence((b) => void (b.calls[j].outcome = { kind: 'reply', reply: { jobId: 'J99' } }))).toMatchObject({ kind: 'outcome', entry: j + 1 })
  })

  it('never fills in a missing entry or passes over one too many', () => {
    const last = parseBundle(text).calls.length
    expect(divergence((b) => void b.calls.pop())).toMatchObject({ kind: 'missing-entry', entry: last })
    expect(divergence((b) => void b.calls.push({ ...b.calls[0], correlationId: 'shcDispatch-999' }))).toMatchObject({ kind: 'unused-entry', entry: last + 1, correlationId: 'shcDispatch-999' })
  })

  it('names the first event, the start or the result that differs', () => {
    expect(divergence((b) => void (b.events[40] = `${b.events[40]}0`))).toMatchObject({ kind: 'event', seq: 40 })
    expect(divergence((b) => void b.events.push('9 Extra 0'))).toMatchObject({ kind: 'event', replayed: undefined })
    expect(divergence((b) => void (b.start.hash = 'x'))).toMatchObject({ kind: 'start', field: 'start.hash' })
    expect(divergence((b) => void (b.result.summary.kpis.movesCompleted = 1))).toMatchObject({ kind: 'summary', field: 'summary.kpis.movesCompleted', recorded: 1, replayed: 10 })
  })

  it('a pre-filled yard: its start is one hash', async () => {
    const config = scenario('two-vessels-compete-for-berth')
    const r = recorder({ config: { ...config, yardStart: { mode: 'preset', fillPct: 30 } as never }, untilS: 600, transport: service((e) => answer(e, nearest(e.request))).transport })
    await r.run()
    const bundle = r.bundle()
    expect(bundle.start.events + bundle.events.length).toBe(r.sim.eventLog().length)
    expect(replayBundle(bundle).divergence).toBeNull()
  })
})

describe('reading a file', () => {
  it.each([
    ['not JSON', '{', /not JSON/],
    ['something else', '{"format":"x"}', /not a recording/],
    ['null', 'null', /not a recording/],
    ['a later file version', text.replace('"formatVersion": 1', '"formatVersion": 2'), /file version 2/],
    ['another engine', text.replace(/"engineVersion": "[^"]+"/, '"engineVersion": "0.1.0"'), /engine "0.1.0"/],
    ['another contract', text.replace('"decisionVersion":2', '"decisionVersion":3'), /contract/],
    ['no events', text.replace('"events": [', '"evts": ['), /damaged: \$\.events/],
    ['an outcome nobody knows', text.replace('"kind":"timeout"', '"kind":"magic"'), /damaged: \$\.calls/],
  ])('%s is refused', (_name, file, message) => {
    expect(() => parseBundle(file)).toThrow(message)
  })

  it('keeps the address, headers and wall time out of what is compared', () => {
    const { diagnostics, ...rest } = parseBundle(text)
    expect(diagnostics.wallMs.length).toBe(rest.calls.length)
    expect(JSON.stringify(rest)).not.toMatch(/wallLatencyMs|127\.0\.0\.1|localhost|content-type/i)
  })
})

describe('comparing two arms', () => {
  it('run names do not count, a choice and a result do', async () => {
    const a = (await smooth()).bundle()
    const b = (await smooth(undefined, 'run-2')).bundle()
    expect(compareBundles(a, b)).toBeNull()
    b.calls[2].consequence.choice = { jobId: null }
    expect(compareBundles(a, b)).toMatchObject({ kind: 'call', entry: 3, field: 'consequence.choice.jobId' })
    expect(compareBundles(a, { ...a, calls: a.calls.slice(0, 4) })).toMatchObject({ kind: 'call', entry: 5 })
    expect(compareBundles(a, { ...a, result: { ...a.result, stopReason: 'idle' } })).toMatchObject({ kind: 'summary', field: 'stopReason' })
    expect(valueAt({ a: [1] }, 'a.0')).toBe(1)
  })
})

describe('tt:external', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tt-external-'))
  const file = (name: string) => join(dir, name)
  const run = async (...args: string[]) => {
    const lines: string[] = []
    const code = await runExternalCli(args, (l) => lines.push(l))
    return { code, out: lines.join('\n') }
  }
  // one of the few fixtures in which the two rules choose differently
  const SCENARIO = ['--fixture', 'shc-queue-chained', '--strategy', 'shcDispatch=nearest-job']

  it('records, replays and compares', async () => {
    const first = await run('record', ...SCENARIO, '--in-process', 'nearest-job', '--out', file('a.json'))
    expect(first).toMatchObject({ code: 0, out: expect.stringContaining(`pnpm run tt:external replay ${file('a.json')}`) })
    expect(first.out).toMatch(/Fleet distance: +\d+ m empty/)
    const again = await run('replay', file('a.json'), '--events', file('a.jsonl'), '--all')
    expect(again).toMatchObject({ code: 0, out: expect.stringContaining('First divergence: none') })
    expect(readFileSync(file('a.jsonl'), 'utf8').split('\n')).toHaveLength(parseBundle(readFileSync(file('a.json'), 'utf8')).events.length + 1)
    await run('record', ...SCENARIO, '--in-process', 'oldest-job', '--out', file('b.json'))
    expect((await run('compare', file('a.json'), file('a.json'))).code).toBe(0)
    expect(await run('compare', file('a.json'), file('b.json'))).toMatchObject({ code: 1, out: expect.stringContaining('consequence.choice.jobId') })
  })

  it('fails with the place of the first mismatch', async () => {
    const b = parseBundle(text)
    b.calls[3].request.x += 1
    writeFileSync(file('bad.json'), bundleText(b))
    const { code, out } = await run('replay', file('bad.json'))
    expect(code).toBe(1)
    expect(out).toContain(`entry 4 (${b.calls[3].correlationId}), ${b.calls[3].equipment}, at 00:`)
    expect(out).toContain('field:    request.x')
  })

  it.each([
    [['record', ...SCENARIO, '--in-process', 'nearest-job'], '--out'],
    [['record', ...SCENARIO, '--out', 'x'], 'either --url or --in-process'],
    [['record', ...SCENARIO, '--out', 'x', '--in-process', 'nope'], 'Unknown shcDispatch strategy'],
    [['record', ...SCENARIO, '--out', 'x', '--in-process', 'nearest-job', '--timeout-ms', '0'], 'timeout'],
    [['record', ...SCENARIO, '--out', 'x', '--in-process', 'nearest-job', '--fallback', 'nope'], 'nope'],
    [['record', ...SCENARIO, '--out', 'x', '--in-process', 'nearest-job', '--until', 'moves:3'], '--until time'],
    [['record', ...SCENARIO, '--out', 'x', '--url', 'http://example.com'], 'this machine'],
    [['replay'], 'one file'],
    [['replay', '/nowhere.json'], 'Cannot read'],
    [['replay', 'x', '--url', 'y'], 'takes no --url'],
    [['toString'], 'Unknown command'],
  ])('wrong use: %j', async (args, message) => {
    expect(await run(...args)).toMatchObject({ code: 2, out: expect.stringContaining(message) })
  })
})

// A new ENGINE_VERSION makes the file stale, like the goldens: UPDATE_GOLDEN=1 records it again.
it('the checked-in example replays', async () => {
  const path = fileURLToPath(new URL('../external/examples/recording.golden.json', import.meta.url))
  const made = (await troubled()).bundle()
  if (process.env.UPDATE_GOLDEN === '1' || !existsSync(path)) writeFileSync(path, `${bundleText({ ...made, runId: 'example' })}\n`)
  const example = parseBundle(readFileSync(path, 'utf8'))
  expect(replayBundle(example).divergence).toBeNull()
  expect(compareBundles(example, made)).toBeNull()
})
