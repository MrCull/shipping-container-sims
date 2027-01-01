import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { loadScenario, runCli } from '../cli/runCli'
import { fixtures } from '../scenario/fixtures'
import { presets, SMALL_PRESET_NAME } from '../terminals/presets'

const golden = JSON.parse(
  readFileSync(fileURLToPath(new URL('../scenario/fixtures/tracer-1sts-10-boxes.golden.json', import.meta.url)), 'utf8'),
)

function cli(...args: string[]) {
  const out: string[] = []
  const exitCode = runCli(args, (line) => out.push(line))
  return { exitCode, text: out.join('\n') }
}

describe('CLI runner', () => {
  it('runs a fixture by name and prints the KPI summary, hash and invariant results', () => {
    const { exitCode, text } = cli('--fixture', 'tracer-1sts-10-boxes')
    expect(exitCode).toBe(0)
    expect(text).toContain('tracer-1sts-10-boxes (seed 42)')
    expect(text).toMatch(new RegExp(`Event-log hash:\\s+${golden.eventLogHash}`))
    expect(text).toMatch(/Moves completed:\s+10/)
    expect(text).toMatch(/Invariants:\s+\d+ checks, 0 violations/)
    expect(text).toMatch(/First error:\s+none/)
  })

  it('prints the summed berth time (departed minus berthed over departed vessels) from the KPIs', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tt-cli-'))
    const out = join(dir, 'summary.json')
    const { exitCode, text } = cli('--fixture', 'berth-overtaking', '--out', out)
    expect(exitCode).toBe(0)
    const kpis = JSON.parse(readFileSync(out, 'utf8')).kpis
    const departed = Object.values(kpis.vessels as Record<string, { berthedAtS: number | null; departedAtS: number | null }>).filter(
      (v) => v.berthedAtS !== null && v.departedAtS !== null,
    )
    const total = departed.reduce((a, v) => a + v.departedAtS! - v.berthedAtS!, 0)
    expect(departed.length).toBe(3)
    expect(kpis.quay.berthTimeS.vessels).toBe(3)
    expect(kpis.quay.berthTimeS.total).toBeCloseTo(total, 2)
    expect(text).toContain(`Berth time:       ${kpis.quay.berthTimeS.total} s over 3 vessel(s)`)
  })

  it('writes the summary JSON and the event log (JSON lines) to the output paths', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tt-cli-'))
    const out = join(dir, 'summary.json')
    const events = join(dir, 'events.jsonl')
    expect(cli('--fixture', 'tracer-1sts-10-boxes', '--out', out, '--events', events).exitCode).toBe(0)
    expect(JSON.parse(readFileSync(out, 'utf8'))).toEqual(golden)
    const lines = readFileSync(events, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
    expect(lines).toHaveLength(golden.kpis.eventsProcessed)
    expect(lines[0].type).toBe('ScenarioStarted')
  })

  it('writes an event log longer than one write chunk (5,000 events) whole, in order', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tt-cli-'))
    const events = join(dir, 'events.jsonl')
    const whole = join(dir, 'events.json')
    expect(cli('--fixture', 'yard-grouped', '--events', events, '--events-json', whole).exitCode).toBe(0)
    const text = readFileSync(events, 'utf8')
    expect(text.endsWith('}\n')).toBe(true)
    const lines = text.trimEnd().split('\n').map((l) => JSON.parse(l))
    expect(lines.length).toBeGreaterThan(5000)
    expect(lines).toEqual(JSON.parse(readFileSync(whole, 'utf8')))
  })

  it('honours --seed and --until', () => {
    const seeded = cli('--fixture', 'tracer-1sts-10-boxes', '--seed', '7')
    expect(seeded.text).toContain('(seed 7)')
    expect(seeded.text).not.toContain(golden.eventLogHash)

    const partial = cli('--fixture', 'tracer-1sts-10-boxes', '--until', 'moves:3')
    expect(partial.exitCode).toBe(0)
    expect(partial.text).toMatch(/Stopped:\s+condition/)
    expect(partial.text).toMatch(/Moves completed:\s+3/)

    expect(cli('--fixture', 'tracer-1sts-10-boxes', '--until', 'time:200').text).toMatch(/Sim time:\s+00:03:20/)
  })

  it('loads a scenario config from a JSON file path', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tt-cli-'))
    const file = join(dir, 'custom.json')
    writeFileSync(file, JSON.stringify({ ...fixtures['tracer-1sts-10-boxes'], name: 'custom' }))
    const { exitCode, text } = cli('--fixture', file)
    expect(exitCode).toBe(0)
    expect(text).toContain('custom (seed 42)')
  })

  it('exits non-zero on an invariant failure and prints the first error', () => {
    const { exitCode, text } = cli('--fixture', 'tracer-1sts-10-boxes', '--handlers', 'broken-first-lane')
    expect(exitCode).toBe(1)
    expect(text).toMatch(/Invariants:\s+\d+ checks, 1 violations/)
    expect(text).toMatch(/First error:\s+event #\d+ .*custody\.single-owner/)
  })

  it('prints per-handler KPIs and accepts decision-point options', () => {
    const plain = cli('--fixture', 'tracer-1sts-10-boxes')
    expect(plain.text).toMatch(
      /stsGroundPosition\s+strategy:lowest-free-lane\s+10 calls, 10 ok, 0 fallbacks \(0 timeouts, 0 errors\)/,
    )
    expect(plain.text).toMatch(/sim latency mean 0 s \/ max 0 s, wall mean 0 ms \/ max 0 ms, backlog 0 \(max 1\), idle caused 0 s/)

    const slow = cli(
      '--fixture', 'tracer-1sts-10-boxes',
      '--async-mode', 'keep-running',
      '--strategy', 'stsGroundPosition=highest-free-lane',
      '--latency', 'stsGroundPosition=fixed:1500,timeout:0,error:0',
    )
    expect(slow.exitCode).toBe(0)
    expect(slow.text).toMatch(/stsGroundPosition\s+strategy:highest-free-lane\s+10 calls/)
    expect(slow.text).toMatch(/sim latency mean 1\.5 s \/ max 1\.5 s, wall mean 1500 ms/)
    expect(slow.text).toMatch(/idle caused 15 s/)

    const paused = cli('--fixture', 'tracer-1sts-10-boxes', '--async-mode', 'pause', '--latency', 'stsGroundPosition=uniform:100-900')
    expect(paused.text).toMatch(/sim latency mean 0 s/)
    expect(paused.text).toMatch(/Async mode:\s+pause/)

    expect(cli('--fixture', 'tracer-1sts-10-boxes', '--async-mode', 'sometimes').exitCode).toBe(2)
    expect(cli('--fixture', 'tracer-1sts-10-boxes', '--strategy', 'stsGroundPosition=nope').exitCode).toBe(2)
    expect(cli('--fixture', 'tracer-1sts-10-boxes', '--latency', 'stsGroundPosition=soon').exitCode).toBe(2)
    expect(cli('--fixture', 'tracer-1sts-10-boxes', '--latency', 'noSuchPoint=fixed:5').exitCode).toBe(2)
  })

  it('exits 2 with usage help on bad arguments', () => {
    expect(cli().exitCode).toBe(2)
    expect(cli('--fixture', 'no-such-fixture').text).toMatch(/Unknown fixture/)
    expect(cli('--preset', 'nope').exitCode).toBe(2)
    expect(cli('--fixture', 'tracer-1sts-10-boxes', '--until', 'banana').exitCode).toBe(2)
    expect(cli('--fixture', 'tracer-1sts-10-boxes', '--moves-scale', '0.5').text).toMatch(/--moves-scale needs --preset/)
    expect(cli('--preset', SMALL_PRESET_NAME, '--moves-scale', '0').exitCode).toBe(2)
  })

  it('--moves-scale rebuilds a preset at another moves scale without touching the default', () => {
    const vessels = (scale?: string) => JSON.stringify(loadScenario(undefined, SMALL_PRESET_NAME, scale).vessels)
    expect(vessels('0.1')).toBe(vessels())
    expect(vessels('0.2')).not.toBe(vessels())
    expect(JSON.stringify(presets[SMALL_PRESET_NAME]().vessels)).toBe(vessels())
  })

  it('the npm entry point runs under tsx and sets the process exit code', () => {
    const entry = fileURLToPath(new URL('../cli/run.ts', import.meta.url))
    const stdout = execFileSync(process.execPath, ['--import', 'tsx', entry, '--fixture', 'tracer-1sts-10-boxes'], { encoding: 'utf8' })
    expect(stdout).toContain(golden.eventLogHash)
    let status = 0
    try {
      execFileSync(process.execPath, ['--import', 'tsx', entry, '--fixture', 'tracer-1sts-10-boxes', '--handlers', 'broken-first-lane'], {
        stdio: 'pipe',
      })
    } catch (err) {
      status = (err as { status: number }).status
    }
    expect(status).toBe(1)
  }, 30_000)

  it('--progress prints a line per simulated hour and --sweep-only checks less; neither changes the run', () => {
    const plain = cli('--fixture', 'train-in-and-out')
    const { exitCode, text } = cli('--fixture', 'train-in-and-out', '--progress', '--sweep-only')
    const part = (out: string, label: string): string => out.split('\n').find((l) => l.startsWith(label))!
    const checks = (out: string): number => Number(/(\d+) checks/.exec(part(out, 'Invariants:'))![1])
    const hours = Math.floor(JSON.parse(readFileSync(fileURLToPath(new URL('../scenario/fixtures/train-in-and-out.golden.json', import.meta.url)), 'utf8')).kpis.simTimeS / 3600)
    expect(exitCode).toBe(0)
    expect(hours).toBeGreaterThan(0)
    expect(text.split('\n').filter((l) => /^\d\d:00:00\.000 {2}\d+ moves, \d+ ships done.*, 0 violations, \d+ s$/.test(l))).toHaveLength(hours)
    expect(plain.text).not.toContain('ships done')
    for (const label of ['Event-log hash:', 'Stopped:', 'Sim time:']) expect(part(text, label)).toBe(part(plain.text, label))
    expect(checks(text)).toBeLessThan(checks(plain.text))
  })

  it('--sweep-only still fails a run that is broken where --until stops it', () => {
    const broken = ['--fixture', 'tracer-1sts-10-boxes', '--handlers', 'broken-first-lane', '--no-fail-fast', '--until', 'moves:3']
    expect(cli(...broken).exitCode).toBe(1)
    const { exitCode, text } = cli(...broken, '--sweep-only')
    expect(exitCode).toBe(1)
    expect(text).toContain('Broken at the stop: [')
  })

  it('--warm-up sets the measurement warm-up: KPIs restart at it and the summary reports it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tt-cli-'))
    const out = join(dir, 'summary.json')
    expect(cli('--fixture', 'tracer-1sts-10-boxes', '--warm-up', '300', '--until', 'time:400', '--out', out).exitCode).toBe(0)
    const kpis = JSON.parse(readFileSync(out, 'utf8')).kpis
    expect(kpis.warmUp).toEqual({ durationS: 300, ended: true })
    expect(kpis.simTimeS).toBe(100)
    expect(cli('--fixture', 'tracer-1sts-10-boxes', '--warm-up', '-5').exitCode).toBe(2)
  })
})
