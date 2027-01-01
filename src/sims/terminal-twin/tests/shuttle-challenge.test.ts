/** #659: the beat-the-baseline challenge. Its scoring on made-up runs, and real runs of the fixture that win, draw and miss. */
import { describe, expect, it } from 'vitest'
import type { RunCompletion } from '../experiment/completion'
import { executeReplicateHeadless, type ReplicateResult } from '../experiment/replicate'
import { CHALLENGE_FIXTURE, CHALLENGE_SEEDS, challengePlan, REFERENCE, runProblem, scoreAttempt, type Dispatch } from '../modules/shuttleChallenge'
import { fixtures } from '../scenario/fixtures'
import { CHALLENGE_WORK as work, madeCompletion as made } from './madeCompletion'

const result = (over: Partial<RunCompletion> = {}, rest: Partial<ReplicateResult> = {}): ReplicateResult => ({ kpis: {}, invariantViolations: 0, firstError: null, wallMs: 1, completion: made(over), ...rest })
const reference = made()
const verdictOf = (over: Partial<RunCompletion>): string => {
  const s = scoreAttempt(reference, result(over))
  return s.valid ? s.verdict : `invalid: ${s.problem.kind}`
}

describe('scoring against 1,000 m and 600 s', () => {
  it.each([
    [999.999, 600, 'win'],
    [990, 599, 'win'],
    [1000, 600, 'draw'],
    [1000, 599, 'distance'],
    [1000.001, 600, 'distance'],
    [990, 600.001, 'time'],
    [1000, 600.001, 'both'],
    [1001, 601, 'both'],
  ])('%d m in %d s: %s', (shcEmptyDistanceM, finishedAtS, verdict) => {
    expect(verdictOf({ shcEmptyDistanceM, finishedAtS })).toBe(verdict)
  })

  it('gives the signed differences as they are, and says when a run was the same event for event', () => {
    const s = scoreAttempt(reference, result({ shcEmptyDistanceM: 990, finishedAtS: 612.5, trace: 'b' }))
    expect(s).toEqual({ valid: true, verdict: 'time', distanceM: -10, timeS: 12.5, identical: false })
    expect(scoreAttempt(reference, result())).toMatchObject({ verdict: 'draw', identical: true })
  })

  it('never counts less work, other work or another kind of run, however short', () => {
    const short = { shcEmptyDistanceM: 1, finishedAtS: 1 }
    expect(scoreAttempt(reference, result({ ...short, done: work.slice(1) }))).toEqual({ valid: false, problem: { kind: 'unfinished', done: 31, planned: 32, left: 2, ships: 2 } })
    expect(verdictOf({ ...short, done: work.slice(1), planned: work.slice(1) })).toBe('invalid: unfinished')
    expect(verdictOf({ ...short, done: [...work.slice(1), work[1]].sort() })).toBe('invalid: unfinished')
    expect(verdictOf({ ...short, departed: ['V001'] })).toBe('invalid: unfinished')
    expect(verdictOf({ ...short, status: 'ready' })).toBe('invalid: unfinished')
    expect(verdictOf({ ...short, shcEmptyDistanceM: null })).toBe('invalid: noScore')
    expect(verdictOf({ ...short, finishedAtS: NaN })).toBe('invalid: noScore')
    const others = [...work.slice(0, -1), 'V002 load OTHER']
    for (const over of [{ engineVersion: 'y' }, { scenario: 'z' }, { seed: 2 }, { planned: others, done: others }]) expect(verdictOf({ ...short, ...over })).toBe('invalid: other')
  })

  it('refuses a run that broke a rule, failed or gave nothing, as an attempt and as the reference', () => {
    expect(runProblem(result({}, { invariantViolations: 2 }))).toEqual({ kind: 'invariant', count: 2 })
    expect(runProblem(result({}, { firstError: 'boom' }))).toEqual({ kind: 'error', message: 'boom' })
    expect(runProblem({ ...result(), completion: undefined, error: 'gone' })).toEqual({ kind: 'error', message: 'gone' })
    expect(runProblem(result())).toBeNull()
  })
})

describe('the runs of the fixture', () => {
  const run = (seed: number, by: Dispatch) => executeReplicateHeadless(challengePlan(seed, by))
  const paired = (pairingM: number): Dispatch => ({ strategy: 'paired-dual-cycle', pairingM })
  const before = JSON.stringify(fixtures[CHALLENGE_FIXTURE])
  const scores = (seed: number, tries: Dispatch[]) => {
    const ref = run(seed, REFERENCE)
    expect(runProblem(ref)).toBeNull()
    return tries.map((by) => scoreAttempt(ref.completion!, run(seed, by))).map((s) => (s.valid ? s.verdict + (s.identical ? ' (same run)' : '') : s.problem))
  }

  it('can be won, drawn and missed on the practice seed, and the idea that wins there fails on the second', () => {
    const [practice, second] = CHALLENGE_SEEDS
    expect(scores(practice, [REFERENCE, paired(100), paired(150), paired(200), paired(300), { strategy: 'nearest-job', pairingM: null }]))
      .toEqual(['draw (same run)', 'draw (same run)', 'both', 'distance', 'win', 'distance'])
    expect(scores(second, [paired(300), paired(150)])).toEqual(['time', 'win'])
    expect(JSON.stringify(fixtures[CHALLENGE_FIXTURE])).toBe(before)
  })

  it('cannot be won by pairing on the seed of the fixture itself, which is why it is not a round', () => {
    for (const verdict of scores(fixtures[CHALLENGE_FIXTURE].seed, [100, 150, 220, 300].map(paired))) expect(verdict).not.toBe('win')
  })

  it('goes on until both vessels are away, and counts the work by box', () => {
    const { completion } = run(CHALLENGE_SEEDS[0], REFERENCE)
    expect(completion!.departed).toEqual(['V001', 'V002'])
    expect(completion!.done.filter((w) => w.startsWith('V001 discharge '))).toHaveLength(16)
    expect(completion!.done.filter((w) => w.startsWith('V002 load '))).toHaveLength(16)
    expect(new Set(completion!.done).size).toBe(32)
    expect(completion!.finishedAtS).toBeGreaterThan(3600)
  })
})
