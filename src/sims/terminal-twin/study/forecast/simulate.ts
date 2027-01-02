/** A forecast study on this simulator's own shifts (#665): different made-up days of one terminal, each run once. */
import { ENGINE_VERSION } from '../../engine'
import type { ScenarioConfig } from '../../scenario/types'
import { StudyError, digest, ranClean, startRun, type OnProgress } from '../common'
import { captureShift } from './capture'
import { SPLIT_GROUPS, type ForecastData, type SplitGroup } from './types'

export interface ForecastStudyInput {
  workloads: { name: string; scenario: ScenarioConfig }[]
  /** Made-up days per group and workload. */
  days: Record<SplitGroup, number>
  seed: number
  /** Stop each run here (s); absent = when every ship's work is done, or at the scenario's own end. */
  horizonS?: number
}

/** A day is smaller than the planned one by up to this share, per call, and its ships come up to this much earlier or later. */
const LEAST_WORK = 0.7
const ETA_SPREAD_S = 3600

/** What was asked of the terminal, not how it was worked: a new seed, strategy or crane does not make another day. */
export const demandDayOf = (s: ScenarioConfig): string =>
  digest([
    s.vessels.map((v) => [v.arrivalS, v.sizeClass, v.discharge, v.load, v.transshipment, v.dischargeTransshipment ?? 0, v.empties ?? [], v.sizeMix ?? null]),
    s.landside ? [s.landside.hourlyProfile, s.landside.scripted ?? [], s.landside.appointments ?? null, s.landside.mix] : null,
    s.rail?.timetable ?? null,
  ])

/** A number in [0, 1) that depends on nothing but its name. */
export function share(...name: (string | number)[]): number {
  let h = 2166136261
  for (const c of JSON.stringify(name)) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  h = Math.imul(h ^ (h >>> 15), 2246822507)
  return ((h ^ (h >>> 13)) >>> 0) / 2 ** 32
}

/** Made-up day `n` of a scenario: other call sizes and arrival times, never more work than the scenario plans (#665). */
export function demandDay(scenario: ScenarioConfig, n: number, seed: number): ScenarioConfig {
  const vessels = scenario.vessels.map((v) => {
    const scale = (what: string): number => LEAST_WORK + (1 - LEAST_WORK) * share(seed, n, v.id, what)
    const onward = v.dischargeTransshipment ?? 0 // linked to the ship that loads them: left alone
    return {
      ...v,
      discharge: onward + Math.round((v.discharge - onward) * scale('discharge')),
      load: Math.round(v.load * scale('load')),
      // a ship that is at the quay when the shift starts stays there
      arrivalS: v.arrivalS === 0 ? 0 : Math.max(0, Math.round(v.arrivalS + ETA_SPREAD_S * (2 * share(seed, n, v.id, 'eta') - 1))),
    }
  })
  return { ...scenario, vessels }
}

/** Draws to try for one more day before a scenario is said to have too few. */
const MAX_DRAWS = 200

/** The days to run, all different: small ships give the same call sizes again and again. Found before anything runs. */
function planDays({ workloads, days, seed }: ForecastStudyInput): { id: string; name: string; group: SplitGroup; n: number; day: ScenarioConfig; demand: string }[] {
  const seen = new Set<string>()
  return workloads.flatMap(({ name, scenario }) => {
    let n = 0
    return SPLIT_GROUPS.flatMap((group) =>
      Array.from({ length: days[group] }, (_, i) => {
        const last = n + MAX_DRAWS
        for (;;) {
          n++
          const day = demandDay(scenario, n, seed)
          const demand = demandDayOf(day)
          if (!seen.has(demand)) {
            seen.add(demand)
            return { id: `${name} ${group} ${i + 1}`, name, group, n, day, demand }
          }
          if (n >= last) throw new StudyError('too-few-days', `${name} has too little work to make up that many different days`)
        }
      }),
    )
  })
}

const layoutOf = (s: ScenarioConfig): string => (s.site ? `${s.site.terminalId}/${s.site.versionId}` : s.name)

export function simulateForecasts(input: ForecastStudyInput, onProgress: OnProgress = () => {}): ForecastData {
  const { workloads, days, seed, horizonS } = input
  for (const g of SPLIT_GROUPS) if (!Number.isInteger(days[g]) || days[g] < 0) throw new StudyError('bad-days', `the number of ${g} days must be a whole number of 0 or more`)
  if (days.test === 0) throw new StudyError('bad-days', 'at least one test day is needed')
  if (new Set(workloads.map((w) => w.name)).size !== workloads.length) throw new StudyError('bad-workload', 'two workloads have the same name')
  const plan = planDays(input)
  const total = plan.length
  const data: ForecastData = { study: workloads.map((w) => w.scenario.name).join(' + '), basis: 'simulated', engineVersion: ENGINE_VERSION, shifts: [], forecasts: [], skipped: [], outcomes: [] }
  plan.forEach(({ id, name, group, n, day, demand }, done) => {
    onProgress(done, total, id)
    const runSeed = seed + n
    const sim = startRun(day, runSeed)
    data.shifts.push({ id, group, day: demand, workload: name, layout: layoutOf(day), seed: runSeed, configDigest: digest(day) })
    const { forecasts, skipped, outcomes } = captureShift(sim, id, horizonS)
    // a run that broke a rule tells nothing about its ships
    if (!ranClean(sim)) throw new StudyError('run-failed', `${id} (seed ${runSeed}) failed: ${sim.firstError?.message ?? 'a broken invariant'}`)
    data.forecasts.push(...forecasts)
    data.skipped.push(...skipped)
    data.outcomes.push(...outcomes)
  })
  onProgress(total, total, 'done')
  return data
}
