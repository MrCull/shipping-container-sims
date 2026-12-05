/**
 * STS productivity from a saved event log: `pnpm run tt:sts <events.jsonl> [--until <seconds>]`.
 * Make the log with `pnpm run tt:run --preset "TTI Algeciras, peak day" --until time:7200 --events /tmp/peak.jsonl`.
 * Prints each crane's time per bucket (see `engine/stsProductivity.ts`) from its first work package to `--until`
 * (default: the last event).
 * `--rail-classes` (#417) adds the rail-wait classes (see `engine/stsRailClasses.ts`); it exits 1 when the classified
 * seconds differ from the rail bucket.
 */
import { readEventLines } from './eventLines'
import { assertRailTotals, formatStsProductivity, formatStsRailClasses, stsProductivity, stsRailClasses } from '../engine'

const USAGE = 'Usage: pnpm run tt:sts <events.jsonl> [--until <seconds>] [--rail-classes]'

export function runStsCli(argv: string[]): number {
  const at = argv.indexOf('--until')
  const file = argv.find((a, i) => !a.startsWith('--') && !(at >= 0 && i === at + 1))
  if (!file || argv.includes('--help')) {
    console.log(USAGE)
    return file ? 0 : 2
  }
  const events = readEventLines(file)
  const until = at >= 0 ? Number(argv[at + 1]) : (events[events.length - 1]?.t ?? 0)
  if (!Number.isFinite(until)) {
    console.error(USAGE)
    return 2
  }
  console.log(formatStsProductivity(stsProductivity(events, until)))
  if (argv.includes('--rail-classes')) {
    const classes = stsRailClasses(events, until)
    console.log(`\n${formatStsRailClasses(classes)}`)
    try {
      assertRailTotals(classes)
    } catch (err) {
      console.error((err as Error).message)
      return 1
    }
  }
  return 0
}

process.exitCode = runStsCli(process.argv.slice(2))
