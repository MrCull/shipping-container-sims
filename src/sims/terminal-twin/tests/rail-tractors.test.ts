/** Trains where trucks are served at the block ends (#600): terminal tractors with trailers run the boxes between the trucks. */
import { describe, expect, it } from 'vitest'
import { createSimulation, isRailTractorId, landsideGraphOf, railCrossingOf, railLayoutOf, type EngineEvent, type EventOf } from '../engine'
import { fixtureDefinitions } from '../scenario/fixtures/definitions'
import { validateScenario } from '../scenario/validate'

const config = () => fixtureDefinitions['train-with-tractors']()
const of = <K extends EngineEvent['type']>(events: readonly EngineEvent[], type: K) => events.filter((e) => e.type === type) as EventOf<K>[]

describe('a train served by tractors at the block ends', () => {
  const sim = createSimulation(config(), {}, { invariants: { enabled: true, failFast: true } })
  sim.runUntil()
  const events = sim.eventLog()
  const train = sim.query.train('TRAIN01')
  const boxes = Object.values(train.boxes)

  it('is a scenario without problems', () => {
    expect(validateScenario(config()).errors).toEqual([])
  })

  it('brings every box to the yard and leaves on time with the booked ones', () => {
    expect(train.status).toBe('departed')
    const [came, went] = [boxes.filter((b) => b.way === 'in'), boxes.filter((b) => b.way === 'out')]
    expect(came).toHaveLength(10)
    expect(went.length).toBeGreaterThan(5)
    expect(came.every((b) => sim.query.container(b.containerId).custody.kind === 'yardSlot')).toBe(true)
    expect(went.every((b) => sim.query.container(b.containerId).custody.kind === 'external')).toBe(true)
    expect(train.missed).toEqual([])
  })
})
