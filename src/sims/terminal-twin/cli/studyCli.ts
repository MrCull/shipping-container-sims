/**
 * The what-if studies (#663, #664, #665):
 *
 *   pnpm run tt:study cranes   other crane splits for one ship
 *   pnpm run tt:study outage   one yard crane stands still, with and without sending boxes elsewhere
 *   pnpm run tt:study forecast how good the forecasts of a ship's finish are
 *
 * Exit codes: 0 ok, 1 the study could not be made or its runs may not be compared, 2 usage error.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { mergePatch } from '../experiment/mergePatch'
import type { ScenarioConfig } from '../scenario/types'
import { StudyError } from '../study/common'
import type { OnProgress, StudyProgress, StudyStep } from '../study/progress'
import { runCraneSeeds } from '../study/craneSeeds'
import { checkMinDays, evaluateForecasts } from '../study/forecast/evaluate'
import { exampleShiftFile } from '../study/forecast/example'
import { readShiftFile } from '../study/forecast/shiftFile'
import { simulateForecasts } from '../study/forecast/simulate'
import type { ForecastData } from '../study/forecast/types'
import { outageRequestOf, runOutageStudy } from '../study/outage'
import { presets } from '../terminals/presets'
import { UsageError, loadScenario } from './runCli'
import { readPatchArg } from './scenarioPatch'
import { formatCraneSeeds, formatCraneStudy, formatForecastReport, formatIssues, formatOutageStudy } from './studyFormat'

export const STUDY_USAGE = `Usage: pnpm run tt:study <cranes | outage | forecast> [options]

Every study: (--preset <name> | --fixture <name|file.json>) [--patch <json|file>] [--moves-scale <n>] [--seed <n>] [--horizon <s>] [--json <file>]

cranes     --vessel <id>        The ship (required)
           --seeds <a,b,...>    Several seeds, each with its own control
           --only <kind>        Run only 'shift' (one bay to a neighbour) or 'fewer-cranes'; default the best of both
           --transfer           Also try one bay that changes cranes during the work
outage     --asc <id>           The yard crane, in a block with two (required)
           --at <s>             When the stop is asked for (required)
           --duration <s>       How long it stands still (default 1800)
           --replay <file>      Make a saved study again (from --json) instead
forecast   --peak-preset <name> A second workload, judged apart
           --days <f,c,t>       Made-up days to fit, calibrate and test on (default 5,20,10)
           --min-days <n>       Fewest calibration days for a range (default 20)
           --shifts <file>      Judge the forecasts of a shift file instead
           --write-example <f>  Write a made-up shift file and stop`

const number = (text: string | undefined, name: string): number | undefined => {
  if (text === undefined) return undefined
  const n = Number(text)
  if (text.trim() === '' || !Number.isFinite(n)) throw new UsageError(`Bad ${name} "${text}" (a number)`)
  return n
}
const numbers = (text: string, name: string): number[] => text.split(',').map((x) => number(x, name) as number)

const OPTIONS = {
  preset: { type: 'string' },
  fixture: { type: 'string' },
  patch: { type: 'string' },
  'moves-scale': { type: 'string' },
  seed: { type: 'string' },
  horizon: { type: 'string' },
  json: { type: 'string' },
  vessel: { type: 'string' },
  seeds: { type: 'string' },
  only: { type: 'string' },
  transfer: { type: 'boolean' },
  asc: { type: 'string' },
  at: { type: 'string' },
  duration: { type: 'string' },
  replay: { type: 'string' },
  'peak-preset': { type: 'string' },
  days: { type: 'string' },
  'min-days': { type: 'string' },
  shifts: { type: 'string' },
  'write-example': { type: 'string' },
  help: { type: 'boolean' },
} as const

type Values = { [K in keyof typeof OPTIONS]?: (typeof OPTIONS)[K]['type'] extends 'boolean' ? boolean : string }
type Result = { lines: string[]; json: unknown; ok: boolean }

const COMMON = ['preset', 'fixture', 'patch', 'moves-scale', 'seed', 'horizon', 'json']
const OWN: Record<string, string[]> = { cranes: ['vessel', 'seeds', 'only', 'transfer'], outage: ['asc', 'at', 'duration', 'replay'], forecast: ['peak-preset', 'days', 'min-days', 'shifts', 'write-example'] }

const readJson = (file: string): unknown => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (err) {
    throw new UsageError(`Cannot read ${file}: ${(err as Error).message}`)
  }
}

function scenarioOf(v: Values, preset = v.preset): ScenarioConfig {
  const base = loadScenario(v.fixture, preset, v['moves-scale'])
  return v.patch === undefined ? base : (mergePatch(base, readPatchArg(v.patch)) as ScenarioConfig)
}

function cranes(v: Values, onProgress: OnProgress): Result {
  if (!v.vessel) throw new UsageError('Missing --vessel')
  if (v.seed !== undefined && v.seeds !== undefined) throw new UsageError('Use either --seed or --seeds, not both')
  if (v.only !== undefined && v.only !== 'shift' && v.only !== 'fewer-cranes') throw new UsageError(`Bad --only "${v.only}" (shift or fewer-cranes)`)
  const scenario = scenarioOf(v)
  const seeds = v.seeds === undefined ? [number(v.seed, '--seed') ?? scenario.seed] : numbers(v.seeds, '--seeds')
  const result = runCraneSeeds({ scenario, vesselId: v.vessel, horizonS: number(v.horizon, '--horizon'), only: v.only, transfer: v.transfer }, seeds, onProgress)
  return {
    lines: [...result.studies.flatMap((s) => [...formatCraneStudy(s), '']), ...(seeds.length > 1 ? formatCraneSeeds(result) : [])],
    json: result,
    ok: result.studies.every((s) => s.control.clean && s.arms.every((a) => a.comparison.verdict !== 'invalid')),
  }
}

function outage(v: Values, onProgress: OnProgress): Result {
  let request
  if (v.replay !== undefined) request = outageRequestOf(readJson(v.replay))
  else {
    if (!v.asc) throw new UsageError('Missing --asc')
    const at = number(v.at, '--at')
    if (at === undefined) throw new UsageError('Missing --at')
    const scenario = scenarioOf(v)
    request = { scenario, seed: number(v.seed, '--seed') ?? scenario.seed, ascId: v.asc, at, durationS: number(v.duration, '--duration'), horizonS: number(v.horizon, '--horizon') }
  }
  const study = runOutageStudy(request, onProgress)
  return { lines: formatOutageStudy(study), json: study, ok: study.problems.length === 0 }
}

function forecast(v: Values, onProgress: OnProgress): Result {
  if (v['write-example'] !== undefined) {
    writeFileSync(v['write-example'], `${JSON.stringify(exampleShiftFile(), null, 1)}\n`)
    return { lines: [`Wrote ${v['write-example']}`], json: null, ok: true }
  }
  const minDays = number(v['min-days'], '--min-days')
  if (minDays !== undefined) checkMinDays(minDays)
  const notes: string[] = []
  let data: ForecastData
  if (v.shifts !== undefined) {
    const read = readShiftFile(readJson(v.shifts), (name) => presets[name]?.() ?? null)
    notes.push(...formatIssues('Left out:', read.excluded))
    if (!read.data) return { lines: [...formatIssues('The file has mistakes:', read.errors), ...notes], json: read, ok: false }
    data = read.data
  } else {
    const days = v.days === undefined ? [5, 20, 10] : numbers(v.days, '--days')
    if (days.length !== 3) throw new UsageError('--days needs three numbers, such as 5,20,10')
    const scenario = scenarioOf(v)
    const workloads = [{ name: 'normal', scenario }]
    if (v['peak-preset'] !== undefined) workloads.push({ name: 'peak', scenario: scenarioOf(v, v['peak-preset']) })
    data = simulateForecasts({ workloads, days: { fit: days[0], calibration: days[1], test: days[2] }, seed: number(v.seed, '--seed') ?? scenario.seed, horizonS: number(v.horizon, '--horizon') }, onProgress)
  }
  notes.push(...(data.failed ?? []).map((f) => `Left out, its run broke a rule: ${f.shift}: ${f.why}`))
  const report = evaluateForecasts(data, minDays === undefined ? {} : { minDays })
  return { lines: [...formatForecastReport(report), ...notes], json: { report, data }, ok: true }
}

const STUDIES: Record<string, (v: Values, onProgress: OnProgress) => Result> = { cranes, outage, forecast }

const stepText = (s: StudyStep): string => {
  if (s.kind === 'split') return s.change.kind === 'shift' ? `bay ${s.change.bay}: ${s.change.fromStsId} to ${s.change.toStsId}` : `${s.change.cranes} cranes`
  if (s.kind === 'outage') return `arm ${s.arm}`
  return s.kind === 'day' ? `${s.group} day ${s.n} of ${s.of}` : s.kind
}
/** A line for every run, and for every tenth of the work. */
function progressLines(print: (line: string) => void): OnProgress {
  let last = ''
  return (p: StudyProgress) => {
    const key = `${p.seed ?? ''} ${p.run} ${Math.floor(p.share * 10)}`
    if (key !== last) print(`${p.seed === undefined ? '' : `seed ${p.seed}, `}run ${p.run} of ${p.of}: ${stepText(p.step)}, ${Math.round(p.share * 100)}% done`)
    last = key
  }
}

export function runStudyCli(argv: string[], print: (line: string) => void = console.log, progress: (line: string) => void = () => {}): number {
  try {
    const { values, positionals } = parseArgs({ args: argv, options: OPTIONS, strict: true, allowPositionals: true })
    const v = values as Values
    if (v.help) {
      print(STUDY_USAGE)
      return 0
    }
    const [name, ...rest] = positionals
    const study = Object.hasOwn(STUDIES, name ?? '') ? STUDIES[name] : undefined
    if (!study || rest.length > 0) throw new UsageError('Name one study: cranes, outage or forecast')
    const other = Object.keys(v).find((k) => !COMMON.includes(k) && !OWN[name].includes(k))
    if (other) throw new UsageError(`--${other} is not an option of ${name}`)
    const { lines, json, ok } = study(v, progressLines(progress))
    for (const line of lines) print(line)
    if (v.json !== undefined && json !== null) writeFileSync(v.json, `${JSON.stringify(json)}\n`)
    return ok ? 0 : 1
  } catch (err) {
    if (err instanceof StudyError) {
      print(`The study cannot be made: ${err.message} (${err.code})`)
      return 1
    }
    // the message of a wrong argument; a failing engine keeps its stack
    if (err instanceof UsageError || (err as { code?: string }).code?.startsWith('ERR_PARSE_ARGS') || (err as Error).message.startsWith('Bad --patch')) {
      print(`Error: ${(err as Error).message}`)
      print(STUDY_USAGE)
      return 2
    }
    throw err
  }
}
