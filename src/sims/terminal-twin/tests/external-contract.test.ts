/** The contract of outside shuttle decisions (#666). `external/examples/messages.json` is read by the .NET example too (`--check`). */
import { describe, expect, it } from 'vitest'
import type { ShcDispatchRequest } from '../engine'
import messages from '../external/examples/messages.json'
import { readReply, requestProblem, type RequestEnvelope } from '../external/contract'
import { schemaProblem } from '../external/jsonSchema'
import { answer, json, nearest, recorder, scenario, service } from './external-harness'

const requests = messages.requests as unknown as { name: string; valid: boolean; message: RequestEnvelope }[]
const asked = (name: string): RequestEnvelope => requests.find((r) => r.name === name)!.message

describe('shared examples', () => {
  it.each(requests)('request, $name', ({ valid, message }) => {
    expect(requestProblem(message) === null).toBe(valid)
  })

  it.each(messages.replies)('reply, $name', ({ for: to, valid, message }) => {
    const read = readReply(json(message), asked(to))
    expect('reply' in read).toBe(valid)
    if ('reply' in read) expect(read.reply).toStrictEqual(message.reply)
  })

  it.each(messages.nearestJob)('nearest-job, $name', ({ jobId, request }) => {
    expect(nearest(request as ShcDispatchRequest)).toEqual({ jobId })
  })
})

describe('answers that cannot be used', () => {
  const to = asked('two jobs')
  const fine = answer(to, { jobId: 'J1' })
  it.each([
    ['HTTP 204', { ...fine, status: 204, body: '' }, 'http-status', 'HTTP 204 instead of 200'],
    ['HTTP 500 with a valid body', { ...fine, status: 500 }, 'http-status', 'HTTP 500 instead of 200'],
    ['a redirect', { ...fine, status: 307 }, 'http-status', 'HTTP 307 instead of 200'],
    ['text', { ...fine, contentType: 'text/plain' }, 'content-type', 'the answer is not application/json'],
    ['half a body', { ...fine, body: fine.body.slice(0, 20) }, 'malformed-json', 'the answer is not JSON'],
    ['null', json(null), 'invalid-reply', '$: must be object, is null'],
    ['a later contract', json({ schemaVersion: 2, anything: 1 }), 'unsupported-schema', '$.schemaVersion: must be 1'],
    ['no jobId', json({ ...JSON.parse(fine.body), reply: {} }), 'invalid-reply', '$.reply.jobId: is missing'],
    ['another run', json({ ...JSON.parse(fine.body), runId: 'other' }), 'identity-mismatch', '$.runId: is not that of the request'],
  ])('%s', (_name, raw, code, detail) => {
    expect(readReply(raw, to)).toEqual({ failure: { code, detail } })
  })

  it('takes the charset and the order of the keys as they come', () => {
    const { reply, ...rest } = JSON.parse(answer(asked('a pair'), { jobId: 'J1' }).body)
    const body = JSON.stringify({ reply: { twinCarry: false, ...reply }, ...rest })
    const read = readReply({ status: 200, contentType: 'Application/JSON; charset=utf-8', body }, asked('a pair'))
    expect(JSON.stringify(read)).toBe('{"reply":{"jobId":"J1","twinCarry":false}}')
  })
})

it('every request the engine makes fits the schema', async () => {
  const configs = [scenario('twin-discharge-shc'), scenario('shc-paired-dual-cycle', { strategy: 'paired-dual-cycle' }), scenario('shc-queue-chained', { strategy: 'chained-nearest' })]
  for (const config of configs) {
    const { transport, sent } = service((e) => answer(e, nearest(e.request)))
    await recorder({ config, transport }).run()
    expect(sent.length).toBeGreaterThan(5)
    for (const { envelope } of sent) expect(requestProblem(envelope)).toBeNull()
  }
})

it('a schema keyword the checker does not know is an error, never passed over', () => {
  expect(() => schemaProblem({ type: 'string', pattern: 'x' }, 'x')).toThrow(/"pattern"/)
})
