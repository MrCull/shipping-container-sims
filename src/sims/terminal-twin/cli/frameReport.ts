/**
 * Frame benchmark report CLI: reads the JSON the performance panel's Benchmark button downloads and prints one
 * table, so nobody hand-rolls a reader for it.
 *
 *   pnpm run tt:frame-report <file.json>              print the machine, build and one row per stage
 *   pnpm run tt:frame-report <before.json> <after.json>   what changed per stage, and the stages to look at again
 *   ... --record                                      also copy the file or files into docs/benchmarks/
 *
 * Exit codes: 0 ok, 2 usage error or not a benchmark file.
 */
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { BENCHMARK_FORMAT, type BenchmarkReport, type StageResult } from '../modules/frameBenchmark'

/** A stage at or above this holds 60 fps: recorded healthy runs sit between 59.4 and 60.0. */
const HOLDS_60_FPS = 59

const pad = (s: string | number, n: number): string => String(s).padStart(n)

/** One line per stage: fps, frame-time tail, posing, draw load and the speed the clock really reached. */
export function formatFrameReport(report: BenchmarkReport): string {
  const { machine, build, stages } = report
  const lines = [
    `Machine: ${machine.gpu ?? 'GPU hidden'} | ${machine.hardwareConcurrency ?? '?'} cores | ${machine.deviceMemoryGb ?? '?'} GB | screen ${machine.screen}, canvas ${machine.viewport}`,
    `Build:   engine ${build.engineVersion} | commit ${build.commit ?? '?'} | ${build.production ? 'production' : 'DEV build, numbers are not comparable'}`,
    `Run:     ${report.startedAt}, ${report.durationS} s, scenario ${report.scenario.name}`,
    '',
    `${'stage'.padEnd(18)}${pad('speed', 6)}${pad('fps', 7)}${pad('p95 ms', 8)}${pad('p99 ms', 8)}${pad('max ms', 8)}${pad('pose ms', 9)}${pad('gpu ms', 8)}${pad('calls', 7)}${pad('kTris', 7)}${pad('achieved', 10)}`,
  ]
  for (const s of stages) lines.push(stageLine(s))
  lines.push('', headline(stages))
  return lines.join('\n')
}

function stageLine(s: StageResult): string {
  return (
    s.name.padEnd(18) +
    pad(`x${s.speed}`, 6) +
    pad(s.fps.toFixed(1), 7) +
    pad(s.frameMs.p95, 8) +
    pad(s.frameMs.p99, 8) +
    pad(s.frameMs.longest, 8) +
    pad(s.poseMs.toFixed(1), 9) +
    pad(s.gpuMs ? s.gpuMs.mean.toFixed(1) : '-', 8) +
    pad(Math.round(s.drawCalls.mean), 7) +
    pad(Math.round(s.triangles.mean / 1000), 7) +
    pad(s.achievedSpeed, 10) +
    (s.simEnded ? '  sim ended' : '') +
    (s.fps < HOLDS_60_FPS ? '  BELOW 60' : '')
  )
}

/** The numbers `frame-rate.md` asks to record: Overview and close-up on High, and the top speed step. */
function headline(stages: StageResult[]): string {
  const find = (name: string): StageResult | undefined => stages.find((s) => s.name === name)
  const part = (label: string, s: StageResult | undefined): string =>
    s ? `${label} ${s.fps.toFixed(1)} fps, p99 ${s.frameMs.p99} ms` : `${label} not run`
  const top = [...stages].filter((s) => s.name.startsWith('speed-')).pop()
  return [
    'Headline:',
    `  ${part('Overview High', find('overview-high'))}`,
    `  ${part('Close-up High', find('closeup-high'))} (longest frame ${find('closeup-high')?.frameMs.longest ?? '?'} ms)`,
    `  ${top ? `Top speed step x${top.speed}: achieved x${top.achievedSpeed}` : 'No speed steps'}`,
  ].join('\n')
}

const average = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length)

/** Two runs side by side: `before > after` per stage, the averages, and what makes the comparison doubtful. */
export function formatFrameComparison(before: BenchmarkReport, after: BenchmarkReport): string {
  const pairs = before.stages.flatMap((b) => {
    const a = after.stages.find((s) => s.name === b.name)
    return a ? [{ b, a }] : []
  })
  const cell = (b: number, a: number, digits = 1): string => `${b.toFixed(digits)} > ${a.toFixed(digits)}`
  const gpuCell = (b: StageResult, a: StageResult): string => (b.gpuMs && a.gpuMs ? cell(b.gpuMs.mean, a.gpuMs.mean) : '-')
  const run = (label: string, r: BenchmarkReport): string =>
    `${label} commit ${r.build.commit ?? '?'}, engine ${r.build.engineVersion}, ${r.startedAt}, canvas ${r.machine.viewport} at dpr ${r.machine.devicePixelRatio}, ${r.machine.gpu ?? 'GPU hidden'}`
  const lines = [
    run('Before:', before),
    run('After: ', after),
    '',
    `${'stage'.padEnd(18)}${pad('fps', 14)}${pad('longest ms', 16)}${pad('cpu ms', 13)}${pad('gpu ms', 14)}${pad('calls', 13)}${pad('kTris', 13)}`,
  ]
  for (const { b, a } of pairs) {
    const flag = a.fps >= HOLDS_60_FPS ? '' : b.fps >= HOLDS_60_FPS ? '  DROPPED BELOW 60' : '  below 60 in both'
    lines.push(
      b.name.padEnd(18) +
        pad(cell(b.fps, a.fps), 14) +
        pad(cell(b.frameMs.longest, a.frameMs.longest), 16) +
        pad(cell(b.cpuMs, a.cpuMs), 13) +
        pad(gpuCell(b, a), 14) +
        pad(cell(b.drawCalls.mean, a.drawCalls.mean, 0), 13) +
        pad(cell(b.triangles.mean / 1000, a.triangles.mean / 1000, 0), 13) +
        flag,
    )
  }
  const timed = pairs.filter(({ b, a }) => b.gpuMs && a.gpuMs)
  lines.push(
    '',
    `Average over ${pairs.length} stages: cpu ${cell(average(pairs.map((p) => p.b.cpuMs)), average(pairs.map((p) => p.a.cpuMs)), 2)} ms, gpu ${
      timed.length > 0 ? `${cell(average(timed.map((p) => p.b.gpuMs!.mean)), average(timed.map((p) => p.a.gpuMs!.mean)), 2)} ms` : 'not recorded in both files'
    }`,
  )
  const dropped = pairs.filter(({ b, a }) => b.fps >= HOLDS_60_FPS && a.fps < HOLDS_60_FPS)
  if (dropped.length > 0) lines.push(`Repeat before you judge: ${dropped.map((p) => p.b.name).join(', ')}. One dip in one run can be the machine.`)
  const doubts = [
    before.machine.gpu !== after.machine.gpu && 'different GPU',
    before.machine.viewport !== after.machine.viewport && 'different canvas size',
    before.machine.devicePixelRatio !== after.machine.devicePixelRatio && 'different pixel ratio',
    before.build.production !== after.build.production && 'a dev build against a production build',
    before.build.production || after.build.production ? false : 'both are dev builds',
    before.scenario.name !== after.scenario.name && 'different scenario',
    (pairs.length < before.stages.length || pairs.length < after.stages.length) && 'some stages are in one file only',
  ].filter((d): d is string => typeof d === 'string')
  if (doubts.length > 0) lines.push(`NOT A FAIR COMPARISON: ${doubts.join(', ')}.`)
  return lines.join('\n')
}

export function parseReport(text: string): BenchmarkReport {
  const data = JSON.parse(text) as Partial<BenchmarkReport>
  if (data.format !== BENCHMARK_FORMAT || !Array.isArray(data.stages) || !data.machine || !data.build) {
    throw new Error(`not a frame benchmark file of format ${BENCHMARK_FORMAT}`)
  }
  return data as BenchmarkReport
}

function main(argv: string[]): number {
  const files = argv.filter((a) => !a.startsWith('--'))
  if (files.length < 1 || files.length > 2) {
    console.error('Usage: pnpm run tt:frame-report <file.json> [<after.json>] [--record]')
    return 2
  }
  const reports: BenchmarkReport[] = []
  for (const file of files) {
    try {
      reports.push(parseReport(readFileSync(file, 'utf8')))
    } catch (e) {
      console.error(`${file}: ${(e as Error).message}`)
      return 2
    }
  }
  console.log(reports.length === 2 ? formatFrameComparison(reports[0], reports[1]) : formatFrameReport(reports[0]))
  if (argv.includes('--record')) {
    mkdirSync('docs/benchmarks', { recursive: true })
    for (const file of files) {
      const target = join('docs/benchmarks', basename(file))
      copyFileSync(file, target)
      console.log(`\nCopied to ${target}`)
    }
  }
  return 0
}

if (process.argv[1] && /frameReport\.(ts|js)$/.test(process.argv[1])) process.exit(main(process.argv.slice(2)))
