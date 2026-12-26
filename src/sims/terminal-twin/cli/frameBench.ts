/**
 * `pnpm run tt:frame-bench <ref>...`: the in-app Benchmark on this machine's GPU, for one build or to compare several.
 *
 *   pnpm run tt:frame-bench origin/main           one build
 *   pnpm run tt:frame-bench origin/main pr/485    before and after a pull request
 *   --passes 2                                    runs each build twice, in the order A B B A
 *   --quick                                       the seconds-long tour, to try the command; never recorded
 *   --no-record                                   leaves the result out of `docs/benchmarks/`
 *
 * A ref is a commit, a branch or `pr/<number>`. Each is built for production in its own temporary worktree, which is removed
 * at the end. One run takes about 4 minutes, plus a minute per build. Runs one at a time under the machine-wide heavy lock,
 * in a windowless Chrome at 1600x900 (nothing on the screen can cover it), kept off a laptop's efficiency cores (`fullSpeed.ts`). Use mains power and leave the machine alone.
 * Results go to `docs/benchmarks/`: commit them with a line in `docs/optimising/frame-rate.md`, Recorded numbers.
 * Exit 1 when a run failed or the browser had no real GPU, 2 on a usage error.
 */
import { execFileSync, execSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import type { BenchmarkReport } from '../modules/frameBenchmark'
import { launch, startVite } from './browser'
import { isSoftware, resultName, runOrder } from './frameBenchPlan'
import { formatFrameComparison, formatFrameReport, parseReport } from './frameReport'
import { runBrowserAtFullSpeed } from './fullSpeed'
import { acquireHeavyLock } from './heavyLock'

const USAGE = 'Usage: pnpm run tt:frame-bench <commit|branch|pr/number>... [--passes n] [--quick] [--no-record]'
const RUN_TIMEOUT_MS = 15 * 60_000

class UsageError extends Error {}

interface Build {
  ref: string
  commit: string
  dir: string
}

const git = (...args: string[]): string => execFileSync('git', args, { encoding: 'utf8' }).trim()

function resolveRef(ref: string): string {
  const pr = /^pr\/(\d+)$/.exec(ref)?.[1]
  if (!pr && !/^[\w][\w./-]*$/.test(ref)) throw new UsageError(`Not a ref: ${ref}`)
  try {
    if (pr) git('fetch', '-q', 'origin', `pull/${pr}/head`)
    return git('rev-parse', '--verify', '--quiet', pr ? 'FETCH_HEAD' : `${ref}^{commit}`)
  } catch {
    throw new UsageError(`No such commit: ${ref}`)
  }
}

function build(ref: string, commit: string, root: string, index: number): Build {
  const dir = join(root, String(index)).replaceAll('\\', '/')
  console.log(`Building ${ref} (${commit.slice(0, 7)})`)
  git('-c', 'core.longpaths=true', 'worktree', 'add', '-q', '--detach', dir, commit)
  for (const command of ['pnpm install --frozen-lockfile --prefer-offline', 'pnpm exec vite build']) {
    try {
      execSync(command, { cwd: dir, encoding: 'utf8', stdio: 'pipe', maxBuffer: 1 << 26 })
    } catch (e) {
      const { stdout = '', stderr = '' } = e as { stdout?: string; stderr?: string }
      throw new Error(`${command} failed for ${ref}:\n${`${stdout}${stderr}`.slice(-2000)}`, { cause: e })
    }
  }
  return { ref, commit, dir }
}

/** One run of the in-app benchmark; returns the JSON the Benchmark button downloads. */
async function run(b: Build, quick: boolean): Promise<string> {
  const server = await startVite('preview', b.dir)
  try {
    const browser = await launch(false)
    try {
      const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
      const errors: string[] = []
      page.on('pageerror', (e) => errors.push(e.message))
      await page.goto(`${server.base}/sim/terminal-twin?quality=high${quick ? '&benchmark=quick' : ''}`)
      const mute = page.getByRole('button', { name: 'Mute all' })
      if (await mute.count()) await mute.first().click()
      await page.getByTestId('tt-setup-start-button').click()
      const button = page.getByTestId('tt-benchmark-start')
      await page.getByTestId('tt-fps-chip').waitFor()
      if (!(await button.isVisible())) await page.getByTestId('tt-fps-chip').click()
      runBrowserAtFullSpeed()
      const file = page.waitForEvent('download', { timeout: RUN_TIMEOUT_MS })
      await button.click()
      const chunks: Buffer[] = []
      for await (const chunk of await (await file).createReadStream()) chunks.push(chunk as Buffer)
      if (errors.length > 0) throw new Error(`page error in ${b.ref}: ${errors[0]}`)
      return Buffer.concat(chunks).toString('utf8')
    } finally {
      await browser.close()
    }
  } finally {
    server.stop()
  }
}

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { passes: { type: 'string', default: '1' }, quick: { type: 'boolean', default: false }, 'no-record': { type: 'boolean', default: false } },
  })
  const passes = Number(values.passes)
  if (positionals.length === 0 || !Number.isInteger(passes) || passes < 1) throw new UsageError('Give at least one ref, and a whole number of passes')
  const commits = positionals.map(resolveRef)
  const lock = await acquireHeavyLock({ holder: 'tt:frame-bench', onWait: (m) => console.log(m) })
  const root = mkdtempSync(join(tmpdir(), 'tt-bench-'))
  try {
    const builds = commits.map((commit, i) => build(positionals[i], commit, root, i))
    const results: BenchmarkReport[][] = builds.map(() => [])
    for (const i of runOrder(builds.length, passes)) {
      const b = builds[i]
      console.log(`Running ${b.ref} (${b.commit.slice(0, 7)})${values.quick ? ', quick tour' : ', about 4 minutes'}`)
      const text = await run(b, values.quick)
      const report = parseReport(text)
      if (isSoftware(report.machine.gpu)) throw new Error(`no real GPU: the browser drew with ${report.machine.gpu ?? 'an unnamed renderer'}`)
      results[i].push(report)
      if (!values.quick && !values['no-record']) {
        mkdirSync('docs/benchmarks', { recursive: true })
        const path = join('docs/benchmarks', resultName(report.startedAt, report.machine.gpu ?? '', b.commit.slice(0, 7)))
        writeFileSync(path, text)
        console.log(`Recorded ${path}`)
      }
    }
    const [before, ...others] = results
    if (others.length === 0) for (const r of before) console.log(`\n${formatFrameReport(r)}`)
    for (const [n, after] of others.entries()) {
      for (const [p, r] of after.entries()) console.log(`\n${positionals[0]} > ${positionals[n + 1]}, pass ${p + 1}\n${formatFrameComparison(before[p], r)}`)
    }
    return 0
  } finally {
    for (const i of commits.keys()) {
      try {
        execSync(`bash scripts/remove-worktree.sh "${join(root, String(i)).replaceAll('\\', '/')}"`, { stdio: 'pipe' })
      } catch {
        console.error(`Left behind, remove it with scripts/remove-worktree.sh: ${join(root, String(i))}`)
      }
    }
    try {
      rmdirSync(root)
    } catch {
      // not empty: a worktree is still in it, named above
    }
    lock.release()
  }
}

main().then(
  (code) => {
    process.exitCode = code
  },
  (err: unknown) => {
    const usage = err instanceof UsageError || String((err as { code?: unknown }).code).startsWith('ERR_PARSE_ARGS')
    console.error(usage ? `${(err as Error).message}\n${USAGE}` : `tt:frame-bench: ${(err as Error).message}`)
    process.exitCode = usage ? 2 : 1
  },
)
