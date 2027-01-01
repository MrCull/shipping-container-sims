/**
 * An experiment file (format `terminal-twin-experiment` version 1, spec #309) validated, expanded and planned: one fully resolved
 * scenario per config and seed. Runs in Node and in the browser (#653).
 */
import { assertValidScenario, ScenarioValidationError } from '../engine'
import { fixtures } from '../scenario/fixtures'
import { DEFAULT_WARM_UP_S, type ArrivalStow, type ScenarioConfig } from '../scenario/types'
import { presets } from '../terminals/presets'
import { applyDecisionOverrides } from './decisionOverrides'
import { EXPERIMENT_KPIS } from './kpis'
import { isPlainObject, mergePatch, shellQuote } from './mergePatch'
import type { ReplicatePlan } from './replicate'
import type { ExperimentGuard } from './statistics'

export const EXPERIMENT_FORMAT = 'terminal-twin-experiment'

export const DEFAULT_EXPERIMENT_HORIZON_S = 86400
/** Measurement warm-up per replicate (s), excluded from KPIs and the horizon, whatever the yard start. */
export const DEFAULT_EXPERIMENT_WARM_UP_S = 7200
export const DEFAULT_SEED_COUNT = 10

export interface ExperimentConfig {
  name: string
  /** Built-in strategy per decision point. */
  strategies?: Record<string, string>
  /** Strategy params per decision point (`params.<dp>.<name>`), checked against the point's strategy. */
  params?: Record<string, Record<string, number>>
  /** Latency injector per decision point, in the `tt:run --latency` spec syntax (`fixed:200`, `exp:50,timeout:5`). */
  latency?: Record<string, string>
  /** JSON Merge Patch (RFC 7396) on the base `ScenarioConfig`; may not set `endConditions` or `measurementWarmUpS`. */
  patch?: Record<string, unknown>
}

/** Grid factors: a config path (`strategies.<dp>`, `params.<dp>.<name>`, `latency.<dp>`, `patch.<path>`) to its values. */
export interface ExperimentGrid {
  factors: Record<string, unknown[]>
}

export interface ExperimentFile {
  format: typeof EXPERIMENT_FORMAT
  version: 1
  name: string
  description?: string
  base: { preset: string } | { fixture: string }
  /** Measured sim time per replicate (s), the replicate's end condition, counted after the warm-up. Default 24 h. */
  horizonS?: number
  /**
   * Measurement warm-up per replicate (s, 0 = none), excluded from KPIs and the horizon with any yard start mode. It
   * replaces a `yardStart.mode: 'warmup'` scenario's own warm-up (validation warns). Default 2 h.
   */
  warmUpS?: number
  /** An explicit list or a count and first seed. Default 10 seeds from 1. */
  seeds?: number[] | { count: number; from?: number }
  /** The config every other config is compared with. Default the first config. */
  baseline?: string
  primary: { kpi: string }
  /** KPIs that must not get worse than a tolerance, absolute (KPI units) or percent of the baseline mean. */
  guards?: ExperimentGuard[]
  /** Explicit configs (optional when `grid` gives at least one). */
  configs?: ExperimentConfig[]
  /** Expands into extra configs, the cross product of the factor values, after the explicit configs. */
  grid?: ExperimentGrid
}

export class ExperimentError extends Error {}

function validateGuards(guards: unknown): void {
  if (guards === undefined) return
  if (!Array.isArray(guards)) throw new ExperimentError('"guards" must be a list')
  for (const g of guards as ExperimentGuard[]) {
    if (!EXPERIMENT_KPIS[g?.kpi])
      throw new ExperimentError(`Guard: Unknown KPI "${g?.kpi}" (available: ${Object.keys(EXPERIMENT_KPIS).join(', ')})`)
    const t = g.tolerance as Record<string, unknown> | undefined
    const keys = t && typeof t === 'object' ? Object.keys(t) : []
    const value = keys.length === 1 ? t![keys[0]] : undefined
    if (!(keys.length === 1 && (keys[0] === 'abs' || keys[0] === 'pct') && typeof value === 'number' && value >= 0))
      throw new ExperimentError(`Guard "${g.kpi}": "tolerance" must be { "abs": <n >= 0> } or { "pct": <n >= 0> }`)
  }
}

function resolveSeeds(seeds: ExperimentFile['seeds']): number[] {
  if (seeds === undefined) return Array.from({ length: DEFAULT_SEED_COUNT }, (_, i) => i + 1)
  if (Array.isArray(seeds)) {
    if (seeds.length === 0 || !seeds.every(Number.isInteger)) throw new ExperimentError('"seeds" must be a non-empty list of integers')
    return seeds
  }
  const from = seeds.from ?? 1
  if (!Number.isInteger(seeds.count) || seeds.count < 1 || !Number.isInteger(from))
    throw new ExperimentError('"seeds" must be { "count": <n >= 1>, "from": <integer> }')
  return Array.from({ length: seeds.count }, (_, i) => from + i)
}

function resolveBase(base: ExperimentFile['base']): { scenario: ScenarioConfig; flag: string } {
  if (base && 'preset' in base) {
    const build = presets[base.preset]
    if (!build) throw new ExperimentError(`Unknown preset "${base.preset}" (available: ${Object.keys(presets).join(', ')})`)
    return { scenario: build(), flag: `--preset ${JSON.stringify(base.preset)}` }
  }
  if (base && 'fixture' in base) {
    const scenario = fixtures[base.fixture]
    if (!scenario) throw new ExperimentError(`Unknown fixture "${base.fixture}" (available: ${Object.keys(fixtures).join(', ')})`)
    return { scenario, flag: `--fixture ${base.fixture}` }
  }
  throw new ExperimentError('"base" must be { "preset": <name> } or { "fixture": <name> }')
}

const GRID_KINDS = ['strategies', 'params', 'latency', 'patch'] as const
type GridKind = (typeof GRID_KINDS)[number]
/** Path segments a grid factor key has (0: at least two, `patch.<path>`). */
const GRID_DEPTH: Record<GridKind, number> = { strategies: 2, params: 3, latency: 2, patch: 0 }

/** A grid config's name part for one factor: the path without its kind (`latency.<dp>` keeps it, to differ from strategies). */
const factorLabel = (path: string) => (path.startsWith('latency.') ? path : path.slice(path.indexOf('.') + 1))
const factorValue = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v))

/** Set one grid factor value into a config, creating the nested objects on the way. */
function setFactor(config: ExperimentConfig, path: string, value: unknown): void {
  const keys = path.split('.')
  let node = config as unknown as Record<string, unknown>
  for (const key of keys.slice(0, -1)) {
    const next = node[key]
    node = node[key] = isPlainObject(next) ? { ...next } : {}
  }
  node[keys[keys.length - 1]] = value
}

/** The explicit configs, then the grid's cross product in factor order, each named `<factor>=<value>,...`. */
export function expandConfigs(file: ExperimentFile): ExperimentConfig[] {
  const configs = [...(file.configs ?? [])]
  if (file.grid === undefined) return configs
  const factors = file.grid?.factors
  if (!isPlainObject(factors) || Object.keys(factors).length === 0)
    throw new ExperimentError('"grid.factors" must map at least one config path to a list of values')
  const entries = Object.entries(factors)
  for (const [path, values] of entries) {
    const parts = path.split('.')
    const kind = parts[0] as GridKind
    const depth = GRID_DEPTH[kind]
    if (!GRID_KINDS.includes(kind) || (depth ? parts.length !== depth : parts.length < 2) || parts.some((p) => !p))
      throw new ExperimentError(`Grid factor "${path}": expected strategies.<dp>, params.<dp>.<name>, latency.<dp> or patch.<path>`)
    if (!Array.isArray(values) || values.length === 0) throw new ExperimentError(`Grid factor "${path}": values must be a non-empty list`)
  }
  let combos: [string, unknown][][] = [[]]
  for (const [path, values] of entries)
    combos = combos.flatMap((c) => (values as unknown[]).map((v) => [...c, [path, v] as [string, unknown]]))
  for (const combo of combos) {
    const config: ExperimentConfig = { name: combo.map(([p, v]) => `${factorLabel(p)}=${factorValue(v)}`).join(',') }
    for (const [path, value] of combo) setFactor(config, path, value)
    configs.push(config)
  }
  return configs
}

/** Run settings every replicate gets: the measurement warm-up and the measured horizon (s). */
interface RunLength {
  warmUpS: number
  horizonS: number
}

const runLengthOf = (file: ExperimentFile): RunLength => ({
  warmUpS: file.warmUpS ?? DEFAULT_EXPERIMENT_WARM_UP_S,
  horizonS: file.horizonS ?? DEFAULT_EXPERIMENT_HORIZON_S,
})

/**
 * Validate an experiment file (every config, explicit and grid, fully resolved); throws `ExperimentError`, and
 * returns the warnings (a config whose scenario has a yardStart warm-up, which the experiment's warm-up replaces).
 */
export function validateExperiment(file: ExperimentFile): { warnings: string[] } {
  if (!file || typeof file !== 'object') throw new ExperimentError('The experiment file must be a JSON object')
  if (file.format !== EXPERIMENT_FORMAT) throw new ExperimentError(`"format" must be "${EXPERIMENT_FORMAT}"`)
  if (file.version !== 1) throw new ExperimentError('"version" must be 1')
  if (typeof file.name !== 'string' || !file.name) throw new ExperimentError('"name" is required')
  if (file.horizonS !== undefined && !(typeof file.horizonS === 'number' && file.horizonS > 0))
    throw new ExperimentError('"horizonS" must be a positive number')
  if (file.warmUpS !== undefined && !(typeof file.warmUpS === 'number' && Number.isFinite(file.warmUpS) && file.warmUpS >= 0))
    throw new ExperimentError('"warmUpS" must be a number, 0 or more (seconds)')
  const kpi = file.primary?.kpi
  if (!EXPERIMENT_KPIS[kpi])
    throw new ExperimentError(`Unknown KPI "${kpi}" (available: ${Object.keys(EXPERIMENT_KPIS).join(', ')})`)
  validateGuards(file.guards)
  if (file.configs !== undefined && !Array.isArray(file.configs)) throw new ExperimentError('"configs" must be a list')
  resolveSeeds(file.seeds)
  const base = resolveBase(file.base)
  const names = new Set<string>()
  const warnings: string[] = []
  const length = runLengthOf(file)
  const expanded = expandConfigs(file)
  if (expanded.length === 0) throw new ExperimentError('The experiment needs at least one config, in "configs" or from "grid"')
  for (const c of expanded) {
    if (typeof c?.name !== 'string' || !c.name) throw new ExperimentError('Every config needs a "name"')
    if (names.has(c.name)) throw new ExperimentError(`Config name "${c.name}" is used twice`)
    names.add(c.name)
    const allowed = new Set(['name', 'strategies', 'params', 'latency', 'patch'])
    for (const key of Object.keys(c))
      if (!allowed.has(key))
        throw new ExperimentError(`Config "${c.name}": "${key}" is not supported (only strategies, params, latency, patch)`)
    const scenario = buildScenario(base.scenario, c, length)
    const start = scenario.yardStart
    if (start?.mode === 'warmup')
      warnings.push(
        `Config "${c.name}": the scenario has a yardStart warm-up (${start.warmUpS ?? DEFAULT_WARM_UP_S} s); the experiment's warmUpS (${length.warmUpS} s) replaces it`,
      )
  }
  if (file.baseline !== undefined && !names.has(file.baseline))
    throw new ExperimentError(`Baseline "${file.baseline}" is not one of the configs (${[...names].join(', ')})`)
  return { warnings }
}

/**
 * One config's fully resolved scenario: the patch on the base, then the strategies, params and latency shorthand into
 * `decisions.points`, then the experiment's run settings. Throws `ExperimentError` naming the config and field.
 */
function buildScenario(base: ScenarioConfig, config: ExperimentConfig, { warmUpS, horizonS }: RunLength): ScenarioConfig {
  const fail = (field: string, message: string) => new ExperimentError(`Config "${config.name}": ${field}: ${message}`)
  let patched = base
  if (config.patch !== undefined) {
    if (!isPlainObject(config.patch)) throw fail('patch', 'must be a JSON object (a JSON Merge Patch on the base scenario)')
    if ('endConditions' in config.patch)
      throw fail('patch.endConditions', "an experiment may not set end conditions (the horizon is every replicate's run length)")
    if ('measurementWarmUpS' in config.patch)
      throw fail('patch.measurementWarmUpS', 'an experiment sets the measurement warm-up with its "warmUpS" for every replicate')
    patched = mergePatch(base, config.patch) as ScenarioConfig
  }
  const points = applyDecisionOverrides(patched.decisions?.points, config, fail)
  const scenario: ScenarioConfig = {
    ...patched,
    measurementWarmUpS: warmUpS,
    endConditions: { simDurationS: horizonS },
    decisions: { ...patched.decisions, asyncMode: 'pause', points },
  }
  if (config.patch !== undefined) {
    try {
      assertValidScenario(scenario)
    } catch (err) {
      const message = err instanceof ScenarioValidationError ? err.message : `Invalid scenario: ${(err as Error).message}`
      throw fail('patch', message)
    }
  }
  return scenario
}

function commandFor(baseFlag: string, config: ExperimentConfig, seed: number, { warmUpS, horizonS }: RunLength): string {
  const parts = ['pnpm run tt:run', baseFlag, `--seed ${seed}`, '--async-mode pause', '--no-fail-fast', `--warm-up ${warmUpS}`, `--end time:${horizonS}`]
  for (const [dp, s] of Object.entries(config.strategies ?? {})) parts.push(`--strategy ${dp}=${s}`)
  for (const [dp, params] of Object.entries(config.params ?? {}))
    for (const [name, value] of Object.entries(params)) parts.push(`--param ${dp}.${name}=${value}`)
  for (const [dp, spec] of Object.entries(config.latency ?? {})) parts.push(`--latency ${dp}=${spec}`)
  if (config.patch !== undefined) parts.push(`--patch ${shellQuote(JSON.stringify(config.patch))}`)
  return parts.join(' ')
}

/** A validated experiment, expanded and planned: one `ReplicatePlan` per config and seed, configs outer. */
export interface ExperimentPlan {
  file: ExperimentFile
  warnings: string[]
  configs: ExperimentConfig[]
  seeds: number[]
  baseline: string
  warmUpS: number
  horizonS: number
  /** The base as given (`{ preset }` or `{ fixture }`), for the cost estimate. */
  base: ExperimentFile['base']
  replicates: ReplicatePlan[]
}

/** Options of a whole experiment, beside its file (`tt:experiment` flags). */
export interface ExperimentOptions {
  /** Arrival stow of every config's base (`--arrival-stow`, #443); each replicate's `tt:run` command carries it. */
  arrivalStow?: ArrivalStow
}

/** Validate, expand and plan an experiment without running anything. Throws `ExperimentError` for an invalid file. */
export function planExperiment(file: ExperimentFile, options: ExperimentOptions = {}): ExperimentPlan {
  const { warnings } = validateExperiment(file)
  const length = runLengthOf(file)
  const seeds = resolveSeeds(file.seeds)
  const base = resolveBase(file.base)
  if (options.arrivalStow !== undefined) {
    base.scenario = { ...base.scenario, vesselPlanning: { ...base.scenario.vesselPlanning, arrivalStow: options.arrivalStow } }
    base.flag += ` --arrival-stow ${options.arrivalStow}`
  }
  const configs = expandConfigs(file)
  const replicates: ReplicatePlan[] = []
  for (const config of configs) {
    const scenario = buildScenario(base.scenario, config, length)
    for (const seed of seeds)
      replicates.push({ config: config.name, seed, scenario, command: commandFor(base.flag, config, seed, length) })
  }
  return { file, warnings, configs, seeds, baseline: file.baseline ?? configs[0].name, ...length, base: file.base, replicates }
}
