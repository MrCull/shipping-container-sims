/** The crane study on several seeds (#663): the same change, paired with its own control on each seed. */
import { meanCi, type MeanCi } from '../experiment/statistics'
import { StudyError } from './common'
import type { OnProgress } from './progress'
import { runCraneStudy, type CraneStudy, type CraneStudyInput, type CraneVerdict } from './cranes'

export interface CraneSeedSummary {
  /** The change, as named in each study; changes during the work count as one. */
  id: string
  /** Seeds on which it was run at all, and with a usable result. */
  seeds: number
  gainS: MeanCi
  /** Last departure of all ships, arm minus control: above 0 = later (s). */
  lastDepartureLaterS: MeanCi
  verdicts: Partial<Record<CraneVerdict, number>>
}

export interface CraneSeedStudy {
  kind: 'crane-seeds'
  studies: CraneStudy[]
  summary: CraneSeedSummary[]
}

const plain = ({ n, mean, ci }: MeanCi): MeanCi => ({ n, mean, ci })

export function summariseSeeds(studies: readonly CraneStudy[]): CraneSeedSummary[] {
  const byChange = new Map<string, { study: CraneStudy; arm: CraneStudy['arms'][number] }[]>()
  for (const study of studies)
    for (const arm of study.arms) {
      const id = typeof arm.change === 'object' && arm.change.kind === 'transfer' ? 'one bay during the work' : arm.id
      byChange.set(id, [...(byChange.get(id) ?? []), { study, arm }])
    }
  return [...byChange].map(([id, runs]) => {
    const usable = runs.filter(({ arm }) => arm.comparison.verdict !== 'invalid' && arm.comparison.verdict !== 'incomplete')
    const verdicts: CraneSeedSummary['verdicts'] = {}
    for (const { arm } of runs) verdicts[arm.comparison.verdict] = (verdicts[arm.comparison.verdict] ?? 0) + 1
    return {
      id,
      seeds: runs.length,
      gainS: plain(meanCi(usable.map(({ arm }) => arm.comparison.gainS as number))),
      lastDepartureLaterS: plain(meanCi(usable.map(({ study, arm }) => (arm.lastDepartureS as number) - (study.control.lastDepartureS as number)))),
      verdicts,
    }
  })
}

export function runCraneSeeds(input: Omit<CraneStudyInput, 'seed'>, seeds: readonly number[], onProgress: OnProgress = () => {}): CraneSeedStudy {
  if (seeds.length === 0 || new Set(seeds).size !== seeds.length) throw new StudyError('bad-seeds', 'give different seeds')
  const studies = seeds.map((seed, i) => runCraneStudy({ ...input, seed }, (p) => onProgress({ ...p, run: i * p.of + p.run, of: seeds.length * p.of, share: (i + p.share) / seeds.length })))
  return { kind: 'crane-seeds', studies, summary: summariseSeeds(studies) }
}
