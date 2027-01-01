/** A made-up run of the shuttle challenge (#659): all the work done, 1,000 m empty, over at 600 s. */
import type { RunCompletion } from '../experiment/completion'
import { CHALLENGE_FIXTURE } from '../modules/shuttleChallenge'

export const CHALLENGE_WORK = [...Array.from({ length: 16 }, (_, i) => `V001 discharge D${10 + i}`), ...Array.from({ length: 16 }, (_, i) => `V002 load L${10 + i}`)]

export const madeCompletion = (over: Partial<RunCompletion> = {}): RunCompletion => ({
  engineVersion: 'x', scenario: CHALLENGE_FIXTURE, seed: 1, status: 'ended', finishedAtS: 600, planned: CHALLENGE_WORK, done: CHALLENGE_WORK, departed: ['V001', 'V002'],
  shcEmptyDistanceM: 1000, shcKindSwitches: 4, trace: 'a', ...over,
})
