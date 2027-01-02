/** The HTTP side of outside shuttle decisions (#666), against a small server in this process. No .NET needed. */
import { createServer, type RequestListener, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { getStrategy } from '../engine'
import { inProcessTransport } from '../external/inProcess'
import { compareBundles } from '../external/replay'
import { dispatchUrl, httpTransport, MAX_REPLY_BYTES, wallClock } from '../cli/externalHttp'
import { replyEnvelope, type RequestEnvelope } from '../external/contract'
import type { CallOutcome } from '../external/batches'
import { recorder, scenario } from './external-harness'
import { runExternalCli } from '../cli/externalCli'

let server: Server | null = null
afterEach(() => {
  server?.closeAllConnections()
  server?.close()
  server = null
})

async function listen(handler: RequestListener): Promise<URL> {
  const s = createServer(handler)
  server = s
  await new Promise<void>((resolve) => s.listen(0, '127.0.0.1', resolve))
  return dispatchUrl(`http://127.0.0.1:${(s.address() as AddressInfo).port}`)
}

/** Runs until the first call is answered by `handler`; the next ones get HTTP 503. */
async function firstOutcome(handler: RequestListener, timeoutMs = 2000): Promise<{ outcome: CallOutcome; requests: number }> {
  let requests = 0
  const url = await listen((req, res) => (requests++ === 0 ? handler(req, res) : void res.writeHead(503).end()))
  const r = recorder({ config: scenario('shc-1sts-2shc-1wtp', { timeoutMs }), untilS: 400, transport: httpTransport(url), clock: wallClock })
  await r.run()
  const { calls } = r.bundle()
  expect(requests).toBe(calls.length) // one request per call: nothing is tried twice or followed
  return { outcome: calls[0].outcome, requests }
}

/** Written apart from our own nearest-job, as an outside service would be. */
function nearestOf({ request }: RequestEnvelope): string | null {
  let best = request.jobs[0]
  for (const j of request.jobs) {
    const d = [j.distanceM - best.distanceM, j.readyAt - best.readyAt, j.jobId < best.jobId ? -1 : 0].find((x) => x !== 0) ?? 0
    if (d < 0) best = j
  }
  return best?.jobId ?? null
}

it('a whole run over HTTP is the run of our own nearest-job', async () => {
  const seen: { method?: string; url?: string; type?: string }[] = []
  const url = await listen((req, res) => {
    let body = ''
    req.on('data', (c: Buffer) => (body += c.toString()))
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, type: req.headers['content-type'] })
      const envelope = JSON.parse(body) as RequestEnvelope
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify(replyEnvelope(envelope, { jobId: nearestOf(envelope) })))
    })
  })
  const config = scenario('shc-queue-chained') // here a carrier can choose between jobs
  const r = recorder({ config, transport: httpTransport(url), clock: wallClock })
  expect(await r.run()).toBe('ended')
  const own = recorder({ config, runId: 'run-2', transport: inProcessTransport(getStrategy('shcDispatch', 'nearest-job')), clock: wallClock })
  await own.run()
  expect(Math.max(...own.bundle().calls.map((c) => c.request.jobs.length))).toBeGreaterThan(1)
  expect(compareBundles(r.bundle(), own.bundle())).toBeNull()
  expect(r.sim.eventLogHash()).toBe(own.sim.eventLogHash())
  expect(r.bundle().calls.every((c) => c.outcome.kind === 'reply')).toBe(true)
  expect(seen[0]).toEqual({ method: 'POST', url: '/v1/shc-dispatch', type: 'application/json' })
  expect(r.sim.kpiReport().handlers.shcDispatch.wallLatencyMs.max).toBeGreaterThan(0)
})

describe('what goes wrong', () => {
  it.each<[string, RequestListener, Partial<CallOutcome>]>([
    ['a redirect is not followed', (_q, res) => void res.writeHead(307, { location: '/elsewhere' }).end(), { kind: 'failure', code: 'http-status' } as never],
    ['HTTP 204', (_q, res) => void res.writeHead(204).end(), { kind: 'failure', code: 'http-status' } as never],
    ['a closed connection', (req) => void req.socket.destroy(), { kind: 'failure', code: 'connection-failed' } as never],
    ['a connection that breaks in the body', (_q, res) => { res.writeHead(200, { 'content-type': 'application/json', 'content-length': 100 }).write('{'); setTimeout(() => res.destroy(), 10) }, { kind: 'failure', code: 'connection-failed' } as never],
    ['a body without end', (_q, res) => void res.writeHead(200, { 'content-type': 'application/json' }).write(' '.repeat(MAX_REPLY_BYTES + 1)), { kind: 'failure', code: 'body-too-large' } as never],
  ])('%s', async (_name, handler, outcome) => {
    expect((await firstOutcome(handler)).outcome).toMatchObject(outcome)
  })

  it('the deadline covers the body: headers in time are not enough, and the request is given up', async () => {
    let closed = false
    const { outcome } = await firstOutcome((_q, res) => {
      res.on('close', () => (closed = true))
      res.writeHead(200, { 'content-type': 'application/json' }).write('{')
    }, 80)
    expect(outcome).toEqual({ kind: 'timeout', timeoutMs: 80 })
    expect(closed).toBe(true)
  })

  it('no service at all', async () => {
    const url = await listen(() => {})
    await new Promise((resolve) => server?.close(resolve))
    const r = recorder({ config: scenario('shc-1sts-2shc-1wtp'), untilS: 400, transport: httpTransport(url), clock: wallClock })
    await r.run()
    const { calls } = r.bundle()
    expect(calls[0].outcome).toEqual({ kind: 'failure', code: 'connection-failed', detail: 'ECONNREFUSED' })
    expect(JSON.stringify(r.bundle())).not.toContain(url.port)
  })
})

describe('the address', () => {
  it.each(['http://127.0.0.1:5188', 'http://localhost:5188/', 'http://[::1]:5188/v1/shc-dispatch'])('%s', (text) => {
    expect(dispatchUrl(text).pathname).toBe('/v1/shc-dispatch')
  })
  it.each(['https://127.0.0.1', 'http://10.0.0.5:80', 'http://127.0.0.1.example.com', 'http://localhost@example.com', 'http://u:p@127.0.0.1', 'http://127.0.0.1/other', 'http://127.0.0.1/?key=1', 'nonsense'])('%s is refused', (text) => {
    expect(() => dispatchUrl(text)).toThrow()
  })
})

it('a place that cannot be written is wrong use, said before the run', async () => {
  for (const out of ['no-such-folder/a.json', 'package.json/a.json', 'src']) {
    const lines: string[] = []
    const code = await runExternalCli(['record', '--out', out, '--fixture', 'shc-1sts-2shc-1wtp', '--in-process', 'nearest-job'], (line) => lines.push(line))
    expect([code, lines[0]]).toEqual([2, expect.stringContaining(`Cannot write ${out}`)])
  }
})
