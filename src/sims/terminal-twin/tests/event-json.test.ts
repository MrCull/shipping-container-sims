/**
 * #618: the event-log hash takes an event's JSON through shortcuts (a pre-run request is turned into text once, the text
 * comes in pieces, the hash reads bytes). Each must give the very characters `JSON.stringify` gives.
 */
import { describe, expect, it } from 'vitest'
import { createEventJson, createSimulation, HASH_SEED, hashUpdate, type DecisionHandler, type EngineEvent, type HashState } from '../engine'
import { presets } from '../terminals/presets'

/** The text as the hash's contract defines it (docs/kpis-and-reports.md, Event-log hash). */
const plainJson = (ev: EngineEvent): string =>
  JSON.stringify(ev, (k, v) => (k === 'wallLatencyMs' ? undefined : v)).split(',"reverse":true').join('')

function firstDifference(log: readonly EngineEvent[]): EngineEvent | undefined {
  const pieces = createEventJson()
  return log.find((ev) => pieces(ev).join('') !== plainJson(ev))
}

/** The hash as first written, character by character. */
function plainHash([h1, h2]: HashState, text: string): HashState {
  for (let i = 0; i < text.length; i++) {
    h1 = Math.imul(h1 ^ text.charCodeAt(i), 2654435761)
    h2 = Math.imul(h2 ^ text.charCodeAt(i), 1597334677)
  }
  return [h1 >>> 0, h2 >>> 0]
}

describe('the event JSON the log hash takes', () => {
  it('is the plain JSON of every event of a grouped pre-fill and the hour after it', () => {
    const sim = createSimulation(presets['Small automated']!(), {}, { invariants: { enabled: false } })
    sim.runUntil({ time: 3600 })
    const log = sim.eventLog()
    const requests = log.filter((e) => e.type === 'DecisionRequested' && e.payload.preRun)
    expect(requests.some((e) => 'stackTops' in ((e.payload as { request: object }).request)), 'a grouped pre-fill').toBe(true)
    expect(log.some((e) => !(e.payload as { preRun?: true }).preRun), 'events after the pre-fill').toBe(true)
    expect(firstDifference(log)).toBeUndefined()
  })

  it('is the plain JSON of a pre-fill without grouping and with failing replies', () => {
    const config = presets['Small automated']!()
    config.decisions = { ...config.decisions, points: { ...config.decisions?.points, yardAllocation: { strategy: 'nearest-wtp' } } }
    let n = 0
    const failing: DecisionHandler<'yardAllocation'> = () => {
      if (n++ % 3 === 0) throw new Error('no reply')
      return { slotId: null }
    }
    const plain = createSimulation(config, {}, { invariants: { enabled: false } })
    expect(firstDifference(plain.eventLog())).toBeUndefined()
    const failed = createSimulation(config, { yardAllocation: failing }, { invariants: { enabled: false } })
    expect(failed.eventLog().some((e) => e.type === 'DecisionFailed')).toBe(true)
    expect(firstDifference(failed.eventLog())).toBeUndefined()
  })
})

describe('a reply with more in it than a slot', () => {
  it('loses its reverse mark, as every event does', () => {
    const marking: DecisionHandler<'yardAllocation'> = () => ({ slotId: null, note: 1, reverse: true }) as { slotId: null }
    const log = createSimulation(presets['Small automated']!(), { yardAllocation: marking }, { invariants: { enabled: false } }).eventLog()
    expect(log.some((e) => JSON.stringify(e).includes(',"reverse":true'))).toBe(true)
    expect(firstDifference(log)).toBeUndefined()
  })
})

describe('the hash of a text', () => {
  it.each([
    ['plain', '{"id":1}'],
    ['empty', ''],
    ['accents and symbols', '{"name":"Algeciras, Cádiz \u20ac \u{1f6a2}"}'],
    ['longer than the byte buffer', 'a1b2'.repeat(50_000)],
    ['longer than the byte buffer, with an accent at the end', `${'a1b2'.repeat(50_000)}é`],
  ])('is the one the character codes give: %s', (_, text) => {
    expect(hashUpdate(HASH_SEED, text)).toEqual(plainHash(HASH_SEED, text))
  })
})
