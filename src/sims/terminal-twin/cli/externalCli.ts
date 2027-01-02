/**
 * Shuttle decisions from an outside program (#666):
 *
 *   pnpm run tt:external record   run a scenario, ask a local service, save the run
 *   pnpm run tt:external replay   make the saved run again without it
 *   pnpm run tt:external compare  two saved runs: same requests, choices and results?
 *
 * Exit codes: 0 ok, 1 mismatch, broken invariant or engine error, 2 wrong use. Guide: `docs/external-dispatch.md`.
 */
import { randomUUID } from 'node:crypto'
import { accessSync, constants, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { DECISION_POINT_IDS, getStrategy, strategies, summarizeRun, type DecisionHandler, type Simulation } from '../engine'
import { mergePatch } from '../experiment/mergePatch'
import { BundleError, parseBundle, type Bundle } from '../external/bundle'
import { createRecorder, externalConfig, type Clock, type Transport } from '../external/recorder'
import { inProcessTransport } from '../external/inProcess'
import { compareBundles, replayBundle } from '../external/replay'
import type { ScenarioConfig } from '../scenario/types'
import { formatCalls, formatComparison, formatDiagnostics, formatDivergence, formatRun } from './externalFormat'
import { decisionsFromArgs, endConditionsFromArgs, loadScenario, parseUntil, UsageError } from './runCli'
import { readPatchArg } from './scenarioPatch'

/** Assignments printed without `--all`. */
const SHOWN_CALLS = 20

export const EXTERNAL_USAGE = `Usage: pnpm run tt:external <record | replay | compare> [options]

record --out <file>  (--fixture <name|file.json> | --preset <name>)  (--url <address> | --in-process <strategy>)
  --url <address>        The service, e.g. http://127.0.0.1:5188. Only this machine; the path is always /v1/shc-dispatch
  --in-process <name>    No service: a built-in shcDispatch strategy answers through the same batches
                         (${Object.keys(strategies.shcDispatch.strategies).join(', ')})
  --timeout-ms <n>       Wall time for one call, from sending to the last byte of the answer (default 5000)
  --fallback <name>      Built-in strategy that answers when the service does not (default ${strategies.shcDispatch.default})
  --strategy <dp>=<name> Strategy of a decision point (repeatable). That of shcDispatch also sets how the carriers wait and
                         park, and which fields are sent: give both runs of a comparison the same one
  --param <dp>.<name>=<v>, --seed <n>, --patch <json|file>, --moves-scale <n>, --end <cond>   As in tt:run
  --until time:<s>       Stop at this simulated time
  --run-id <id>          Name of this run in the requests (default: a new random one)
  --sweep-only           Check the invariants every 1,000 events only: quicker on a whole day
  --all                  Print every assignment, not the first ${SHOWN_CALLS}

replay <file>            Needs no service and no network
  --events <file>        Also write the event log as JSON lines, for tt:diff
  --all                  As above

compare <file> <file>    Two recordings; run names are left out

Decision points: ${DECISION_POINT_IDS.join(', ')}`

const OPTIONS = {
  out: { type: 'string' },
  fixture: { type: 'string' },
  preset: { type: 'string' },
  url: { type: 'string' },
  'in-process': { type: 'string' },
  'timeout-ms': { type: 'string' },
  fallback: { type: 'string' },
  strategy: { type: 'string', multiple: true },
  param: { type: 'string', multiple: true },
  seed: { type: 'string' },
  patch: { type: 'string' },
  'moves-scale': { type: 'string' },
  end: { type: 'string', multiple: true },
  until: { type: 'string' },
  'run-id': { type: 'string' },
  'sweep-only': { type: 'boolean' },
  all: { type: 'boolean' },
  events: { type: 'string' },
  help: { type: 'boolean' },
} as const
type Values = ReturnType<typeof parseArgs<{ options: typeof OPTIONS }>>['values']

const FLAGS: Record<string, readonly (keyof typeof OPTIONS)[]> = {
  record: (Object.keys(OPTIONS) as (keyof typeof OPTIONS)[]).filter((k) => k !== 'events'),
  replay: ['events', 'all'],
  compare: [],
}

/** Turns what an option or a scenario setting throws into wrong use. */
function usage<T>(make: () => T): T {
  try {
    return make()
  } catch (err) {
    throw err instanceof UsageError ? err : new UsageError((err as Error).message)
  }
}

function number(text: string | undefined, flag: string): number | undefined {
  if (text === undefined) return undefined
  const n = Number(text)
  if (text.trim() === '' || !Number.isFinite(n)) throw new UsageError(`Bad ${flag} "${text}" (a number)`)
  return n
}

function scenarioOf(values: Values): ScenarioConfig {
  let config = loadScenario(values.fixture, values.preset, values['moves-scale'])
  if (values.patch !== undefined) config = mergePatch(config, usage(() => readPatchArg(values.patch as string))) as ScenarioConfig
  const endConditions = endConditionsFromArgs(values.end ?? [])
  if (endConditions) config = { ...config, endConditions }
  const decisions = decisionsFromArgs(config.decisions, undefined, values.strategy ?? [], [], values.param ?? [])
  const timeoutMs = number(values['timeout-ms'], '--timeout-ms')
  const point = { ...decisions?.points?.shcDispatch, ...(timeoutMs === undefined ? {} : { timeoutMs }), ...(values.fallback === undefined ? {} : { fallbackStrategy: values.fallback }) }
  return { ...config, decisions: { ...decisions, points: { ...decisions?.points, shcDispatch: point } } }
}

async function transportOf(values: Values): Promise<{ transport: Transport; clock: Clock; source: string }> {
  if ((values.url === undefined) === (values['in-process'] === undefined)) throw new UsageError('record needs either --url or --in-process')
  // loaded here only: a replay never touches the HTTP code
  const { dispatchUrl, httpTransport, wallClock } = await import('./externalHttp')
  const name = values['in-process']
  if (name === undefined) return { transport: httpTransport(usage(() => dispatchUrl(values.url as string))), clock: wallClock, source: 'http' }
  return { transport: inProcessTransport(usage(() => getStrategy('shcDispatch', name)) as DecisionHandler<'shcDispatch'>), clock: wallClock, source: `in-process:${name}` }
}

const failed = (sim: Simulation): boolean => sim.firstError !== null || sim.invariantReport().violations.length > 0
const quoted = (file: string): string => (/^[\w./\\:-]+$/.test(file) ? file : `"${file}"`)

/** Wrong use when `file` cannot be written: said before a long run, not after it. */
function checkWritable(file: string): void {
  try {
    const there = statSync(file, { throwIfNoEntry: false })
    if (there?.isDirectory()) throw new Error('it is a folder')
    if (!there && !statSync(dirname(resolve(file))).isDirectory()) throw new Error('its folder is a file')
    accessSync(there ? file : dirname(resolve(file)), constants.W_OK)
  } catch (err) {
    throw new UsageError(`Cannot write ${file}: ${(err as Error).message}`)
  }
}

async function record(values: Values, print: (line: string) => void): Promise<number> {
  const { out } = values
  if (!out) throw new UsageError('record needs --out <file>')
  const until = parseUntil(values.until)
  if (values.until !== undefined && until.time === undefined) throw new UsageError('record takes only --until time:<s>')
  checkWritable(out)
  const config = scenarioOf(values)
  const seed = number(values.seed, '--seed')
  const { transport, clock, source } = await transportOf(values)
  const recorder = usage(() => {
    externalConfig(config)
    return createRecorder({ config, seed, runId: values['run-id'] || randomUUID(), source, transport, clock, untilS: until.time ?? null, sweepOnly: values['sweep-only'] })
  })
  await recorder.run()
  const bundle = recorder.bundle()
  writeFileSync(out, `${bundleText(bundle)}\n`)
  for (const line of [...formatCalls(bundle.calls, values.all ? Infinity : SHOWN_CALLS), ...formatRun(bundle.calls, bundle.result.summary, bundle.result.stopReason), ...formatDiagnostics(bundle.diagnostics)]) print(line)
  if (bundle.calls.length > 0 && bundle.calls.every((c) => c.outcome.kind !== 'reply')) print('WARNING: no call got a usable answer. Is the service running?')
  print(`Saved:            ${out}`)
  print(`Replay with:      pnpm run tt:external replay ${quoted(out)}`)
  return failed(recorder.sim) ? 1 : 0
}

/** One call and one event per line: a file that can be read, searched and compared. */
export function bundleText(bundle: Bundle): string {
  const lines = (list: unknown[]) => (list.length === 0 ? '[]' : `[\n${list.map((x) => `    ${JSON.stringify(x)}`).join(',\n')}\n  ]`)
  const fields = Object.entries(bundle).map(([k, v]) => `  ${JSON.stringify(k)}: ${k === 'calls' || k === 'events' ? lines(v as unknown[]) : JSON.stringify(v)}`)
  return `{\n${fields.join(',\n')}\n}`
}

const readBundle = (file: string): Bundle => {
  let text: string
  try {
    text = readFileSync(file, 'utf8')
  } catch {
    throw new UsageError(`Cannot read ${file}`)
  }
  return parseBundle(text)
}

function replay(files: string[], values: Values, print: (line: string) => void): number {
  if (files.length !== 1) throw new UsageError('replay needs one file')
  if (values.events) checkWritable(values.events)
  const bundle = readBundle(files[0])
  const { sim, divergence, calls } = replayBundle(bundle)
  const stopReason = divergence ? 'at the first divergence' : bundle.result.stopReason
  for (const line of [...formatCalls(calls, values.all ? Infinity : SHOWN_CALLS), ...formatRun(calls, summarizeRun(sim), stopReason), ...formatDivergence(divergence, bundle)]) print(line)
  if (values.events) writeFileSync(values.events, sim.eventLog().map((e) => `${JSON.stringify(e)}\n`).join(''))
  return divergence || failed(sim) ? 1 : 0
}

function compare(files: string[], print: (line: string) => void): number {
  if (files.length !== 2) throw new UsageError('compare needs two files')
  const [a, b] = files.map(readBundle)
  const difference = compareBundles(a, b)
  print(`A: ${files[0]} (${a.contract.source})`)
  print(`B: ${files[1]} (${b.contract.source})`)
  for (const line of formatComparison(difference, a, b)) print(line)
  return difference ? 1 : 0
}

export async function runExternalCli(argv: string[], print: (line: string) => void = console.log): Promise<number> {
  try {
    const { values, positionals } = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true })
    const [command, ...files] = positionals
    if (values.help) {
      print(EXTERNAL_USAGE)
      return 0
    }
    if (!Object.prototype.hasOwnProperty.call(FLAGS, command ?? '')) throw new UsageError(`Unknown command "${command ?? ''}"`)
    const wrong = Object.keys(values).find((k) => !FLAGS[command].includes(k as keyof typeof OPTIONS))
    if (wrong) throw new UsageError(`${command} takes no --${wrong}`)
    if (command === 'record') {
      if (files.length > 0) throw new UsageError(`record takes no "${files[0]}"`)
      return await record(values, print)
    }
    return command === 'replay' ? replay(files, values, print) : compare(files, print)
  } catch (err) {
    if (err instanceof BundleError) {
      print(`Error: ${err.message}`)
      return 1
    }
    if (err instanceof UsageError || (err as { code?: string }).code?.startsWith('ERR_PARSE_ARGS')) {
      print(`Error: ${(err as Error).message}`)
      print(EXTERNAL_USAGE)
      return 2
    }
    throw err
  }
}
