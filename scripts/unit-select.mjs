#!/usr/bin/env node
/**
 * Decide which unit tests (vitest projects) a change needs, and optionally run them. `pnpm run verify` uses it.
 *
 *   node scripts/unit-select.mjs [--run] [--json] [--event NAME] [--files-from FILE] [--summary FILE] [--shard i/n] [base] [-- extra vitest args]
 *
 * Rule, first match per path, the scope is the union over paths (spec #375, #396):
 *   - a doc that a unit test reads (`UNIT_READ_DOCS`): the sim of that test.
 *   - other Markdown and any `docs/` folder: ignored.
 *   - smoke-only paths (`scripts/smoke-map.txt`, any `*.smoke.ts`, `src/tests/browser/**`): no unit tests (smoke-select
 *     picks them up). A sim's other `tests/browser/` helpers keep the sim: a unit test reads `renderBudget.budget.ts`.
 *   - `scripts/` files the vitest config or a unit test imports (`UNIT_IMPORTED_SCRIPTS`): all.
 *   - a script with its own `scripts/test-<name>.mjs` (scripts/script-tests.mjs runs it), and that test file: no unit tests
 *     (verify runs the node test whatever the scope; `nodeTestedScripts`).
 *   - `src/sims/<id>/**`: sim `<id>` (Node-only CLI code under a sim included; a new sim folder needs no edit).
 *   - anything else under `src/`, `package.json`, the lockfile, vite/vitest/tsconfig/eslint/playwright config,
 *     `scripts/`, `.github/`: all.
 *   - any other path (`knowledge-base/`, `available-media/`, `.ai/`): no unit tests.
 * Scope `all` runs every vitest project; a list runs the named sims' projects (scripts/vitest-projects.mjs); a sim with
 * no unit tests (no vitest project) is skipped with a reason line; `none` runs nothing and succeeds.
 *
 * Changed paths: `--files-from FILE` (one per line), else the same as scripts/test-related.sh: committed since the
 * base (`base...HEAD`), staged, unstaged and untracked. Base default: on a merge commit its first parent, otherwise
 * the merge-base with origin/main. The first line names the base; an unresolvable base exits 2.
 *
 * Output: human lines (`unit-select: base ...`, `unit-select: scope ...`, one reason per path, the projects), or with
 * `--json` one object `{ base, how, scope, projects, skipped, reasons }` (`projects` is `"all"` or a list; for CI).
 * `--run` then runs `vitest run` with those projects.
 * `--shard i/n` runs part i of n, split by file; fewer than `SPLIT_FROM` test files all run in part 1.
 *
 * CI (#380, .github/workflows/pr-checks.yml): `--event NAME` is the GitHub event; `pull_request` selects from
 * `--files-from`, any other event (push to main, workflow_dispatch) is scope `all` without reading paths.
 * `--summary FILE` appends the scope, projects and reasons as Markdown (the step summary).
 *
 * Test: node --test scripts/test-unit-select.mjs
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { appendFileSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { scriptTests } from './script-tests.mjs'
import { listTestFiles, projectsOf, SHARED_PROJECT, simIdsWithTests } from './vitest-projects.mjs'

const IGNORED = /\.md$|(^|\/)docs\//
const SIM = /^src\/sims\/([^/]+)\//
/**
 * The docs a unit test reads, each with the sim of that test: changing one can turn its test red.
 * `scripts/test-unit-select.mjs` fails when a doc that a unit test reads is missing here.
 */
export const UNIT_READ_DOCS = {
  'docs/reference/london-gateway/MEASUREMENTS.md': 'terminal-twin',
  'src/sims/terminal-twin/docs/decision-points.md': 'terminal-twin',
  'src/sims/terminal-twin/docs/user-guide.md': 'terminal-twin',
}
/** Paths only browser smoke tests use (#396): the smoke map, any `*.smoke.ts`, and the shared smoke helpers. */
const SMOKE_ONLY = /^scripts\/smoke-map\.txt$|\.smoke\.ts$|^src\/tests\/browser\//

/**
 * The `scripts/` files the vitest config or a unit test imports: these select `all` even when they have their own
 * `node --test` file. `scripts/test-unit-select.mjs` fails when a new import is missing here.
 */
export const UNIT_IMPORTED_SCRIPTS = ['scripts/slow-unit-tests.mjs', 'scripts/slow-unit-tests.d.mts', 'scripts/vitest-projects.mjs', 'scripts/vitest-projects.d.mts']

/**
 * The scripts with a `node --test` file of their own, given the file names in `scripts/`: each `test-<name>.mjs` and its
 * `<name>.mjs`. `verify` and CI run those tests whatever the scope (`scripts/script-tests.mjs`), so such a script selects
 * no unit tests. Pure.
 * @param {string[]} names
 * @returns {string[]}
 */
export function nodeTestedScripts(names) {
  return scriptTests(names).node.flatMap((test) => [test, test.replace('/test-', '/')])
}
const CONFIG =
  /^(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml)$|(^|\/)(vite|vitest|playwright)\.config\.[cm]?[jt]s$|(^|\/)tsconfig[^/]*\.json$|(^|\/)eslint\.config\.[cm]?[jt]s$/

/** Why one path selects what it does: `{ sim }`, `{ all }` or nothing. */
function classify(path, nodeTested) {
  if (Object.hasOwn(UNIT_READ_DOCS, path)) return { sim: UNIT_READ_DOCS[path], why: `sim ${UNIT_READ_DOCS[path]} (a unit test reads this doc)` }
  if (IGNORED.test(path)) return { why: path.endsWith('.md') ? 'ignored (Markdown)' : 'ignored (docs/ folder)' }
  if (SMOKE_ONLY.test(path)) return { why: 'no unit tests (smoke-only: browser smoke tests use it, smoke-select picks it up)' }
  if (UNIT_IMPORTED_SCRIPTS.includes(path)) return { all: true, why: 'all (imported by vitest config or a unit test)' }
  if (nodeTested.includes(path)) return { why: 'no unit tests (its node --test file runs in verify and CI)' }
  const m = SIM.exec(path)
  if (m) return { sim: m[1], why: `sim ${m[1]}` }
  if (path.startsWith('src/')) return { all: true, why: 'all (shared src/ code)' }
  if (path === 'pnpm-lock.yaml') return { all: true, why: 'all (lockfile)' }
  if (CONFIG.test(path)) return { all: true, why: 'all (build or test config)' }
  if (path.startsWith('scripts/')) return { all: true, why: 'all (scripts/)' }
  if (path.startsWith('.github/')) return { all: true, why: 'all (.github/)' }
  return { why: 'no unit tests (outside src/ and config)' }
}

/**
 * The unit-test scope for a list of changed paths (repo-relative, `/`-separated). Pure.
 * @param {string[]} files
 * @param {{ nodeTested?: string[] }} [opts] `nodeTested`: scripts with their own node test (`nodeTestedScripts`);
 *   without it every `scripts/` path selects all.
 * @returns {{ scope: 'all' | 'none' | string[], reasons: { path: string, why: string }[] }}
 */
export function selectUnitScope(files, { nodeTested = [] } = {}) {
  const sims = new Set()
  let all = false
  const reasons = []
  for (const path of files) {
    const c = classify(path, nodeTested)
    if (c.sim) sims.add(c.sim)
    if (c.all) all = true
    reasons.push({ path, why: c.why })
  }
  const scope = all ? 'all' : sims.size ? [...sims].sort() : 'none'
  return { scope, reasons }
}

/**
 * The vitest projects a scope runs, given the sims that have a project. Pure.
 * @param {'all' | 'none' | string[]} scope
 * @param {string[]} simsWithTests
 * @returns {{ projects: 'all' | string[], skipped: { sim: string, reason: string }[] }}
 */
export function projectsFor(scope, simsWithTests) {
  if (scope === 'all') return { projects: 'all', skipped: [] }
  if (scope === 'none') return { projects: [], skipped: [] }
  const projects = scope.filter((s) => simsWithTests.includes(s))
  const skipped = scope.filter((s) => !simsWithTests.includes(s)).map((sim) => ({ sim, reason: 'no unit tests (not a vitest project)' }))
  return { projects, skipped }
}

/**
 * The scope for a CI event (#380): a pull request uses its changed paths; a push to main, a manual run and any other
 * event run every project. Pure.
 * @param {string} event the GitHub event name
 * @param {string[]} files
 */
export function selectForEvent(event, files, opts) {
  if (event === 'pull_request') return selectUnitScope(files, opts)
  return { scope: 'all', reasons: [{ path: `(event ${event})`, why: `all (a ${event} run tests every project)` }] }
}

/** From this many test files on, `--shard` splits a selection: below it, starting more machines costs more than it saves. */
export const SPLIT_FROM = 100

/**
 * What one part of a split run does: `{ args }` for vitest, or `{ idle }` with the reason it runs nothing. Pure.
 * @param {string | undefined} shard `i/n`
 * @param {number} testFiles how many the selected projects hold
 * @returns {{ args: string[], idle?: string }}
 */
export function shardPlan(shard, testFiles) {
  if (!shard) return { args: [] }
  const [, i, n] = /^(\d+)\/(\d+)$/.exec(shard) ?? []
  if (!i || Number(i) < 1 || Number(i) > Number(n)) throw new Error(`--shard ${shard}: expected i/n`)
  if (testFiles >= SPLIT_FROM) return { args: [`--shard=${shard}`] }
  return i === '1' ? { args: [] } : { args: [], idle: `${testFiles} test files all run in part 1 of ${n}` }
}

/** Markdown for the CI step summary: scope, projects, skipped sims and one line per changed path. Pure. */
export function summaryMarkdown({ scope, projects, skipped, reasons }) {
  const list = (x) => (Array.isArray(x) ? (x.length ? x.join(' ') : '(none)') : x)
  const lines = [`### Unit-test scope: ${list(scope)}`, '', `Projects: ${list(projects)}`]
  if (Array.isArray(projects) && projects.length === 0) lines.push('', 'Nothing selected: no unit tests to run for this change, a passing no-op.')
  for (const s of skipped) lines.push('', `Skipped sim ${s.sim}: ${s.reason}`)
  if (reasons.length) lines.push('', ...reasons.map((r) => `- \`${r.path}\`: ${r.why}`))
  return lines.join('\n') + '\n'
}

const git = (root, args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

/** The base to compare against, as test-related.sh picks it: `{ sha, how }`, or throws when it does not resolve. */
export function resolveBase(root, given) {
  let ref = given
  let how = 'given'
  if (!ref) {
    try {
      git(root, ['rev-parse', '--verify', '--quiet', 'HEAD^2'])
      ref = 'HEAD^1'
      how = `first parent of merge commit ${git(root, ['rev-parse', '--short', 'HEAD']).trim()}`
    } catch {
      how = 'merge-base with origin/main'
      try {
        ref = git(root, ['merge-base', 'HEAD', 'origin/main']).trim()
      } catch {
        ref = git(root, ['merge-base', 'HEAD', 'main']).trim()
      }
    }
  }
  let sha
  try {
    sha = git(root, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]).trim()
  } catch {
    sha = ''
  }
  if (!sha) throw new Error(`base '${ref}' is not a commit`)
  return { sha, how }
}

/**
 * Where this branch left `base` (default `origin/main`): what the branch itself changed is everything since. Unlike
 * `resolveBase` it holds after a merge of main into the branch, where `HEAD^1` would show what main brought in.
 */
export const forkPoint = (root, base = 'origin/main') => git(root, ['merge-base', base, 'HEAD']).trim()

/** Every path changed since `base`: committed, staged, unstaged and untracked. */
export function changedFiles(root, base) {
  const text = [
    git(root, ['diff', '--name-only', `${base}...HEAD`]),
    git(root, ['diff', '--name-only', 'HEAD']),
    git(root, ['ls-files', '--others', '--exclude-standard']),
  ].join('\n')
  return [...new Set(text.split('\n').map((s) => s.trim()).filter(Boolean))].sort()
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const argv = process.argv.slice(2)
  const dd = argv.indexOf('--')
  const args = dd >= 0 ? argv.slice(0, dd) : argv
  const vitestArgs = dd >= 0 ? argv.slice(dd + 1) : []
  const json = args.includes('--json')
  const runIt = args.includes('--run')
  const valued = ['--files-from', '--event', '--summary', '--shard']
  const valueOf = (flag) => (args.indexOf(flag) >= 0 ? args[args.indexOf(flag) + 1] : undefined)
  const filesFrom = valueOf('--files-from')
  const event = valueOf('--event')
  const summary = valueOf('--summary')
  const valueAt = new Set(valued.map((f) => args.indexOf(f)).filter((i) => i >= 0).map((i) => i + 1))
  const positional = args.filter((a, i) => !a.startsWith('--') && !valueAt.has(i))
  const unknown = args.filter((a) => a.startsWith('--') && !['--json', '--run', ...valued].includes(a))
  if (unknown.length || positional.length > 1) {
    console.error('usage: node scripts/unit-select.mjs [--run] [--json] [--event NAME] [--files-from FILE] [--summary FILE] [--shard i/n] [base] [-- vitest args]')
    process.exit(2)
  }

  let base = { sha: null, how: event && event !== 'pull_request' ? `event ${event}` : `files from ${filesFrom}` }
  let files = []
  try {
    if (event && event !== 'pull_request') files = []
    else if (filesFrom) files = readFileSync(filesFrom, 'utf8').split('\n').map((s) => s.trim()).filter(Boolean)
    else {
      base = resolveBase(root, positional[0])
      files = changedFiles(root, base.sha)
    }
  } catch (e) {
    console.error(`unit-select: ${e.message}`)
    process.exit(2)
  }

  const opts = { nodeTested: nodeTestedScripts(readdirSync(fileURLToPath(new URL('.', import.meta.url)))) }
  const { scope, reasons } = event ? selectForEvent(event, files, opts) : selectUnitScope(files, opts)
  const { projects, skipped } = projectsFor(scope, simIdsWithTests(root))
  if (summary) appendFileSync(summary, summaryMarkdown({ scope, projects, skipped, reasons }))
  const out = json ? console.error : console.log
  if (json) console.log(JSON.stringify({ base: base.sha, how: base.how, scope, projects, skipped, reasons }))
  out(`unit-select: base ${base.sha ? base.sha.slice(0, 7) : '-'} (${base.how})`)
  out(`unit-select: scope ${Array.isArray(scope) ? scope.join(' ') : scope} (${files.length} changed path${files.length === 1 ? '' : 's'})`)
  for (const r of reasons) out(`  ${r.path}: ${r.why}`)
  for (const s of skipped) out(`unit-select: skip sim ${s.sim}: ${s.reason}`)
  const nothing = Array.isArray(projects) && projects.length === 0
  out(`unit-select: projects ${projects === 'all' ? 'all' : nothing ? '(none)' : projects.join(' ')}`)

  if (!runIt) process.exit(0)
  if (nothing) {
    out('unit-select: no unit tests to run for this change: OK')
    process.exit(0)
  }
  const inProjects = (f) => projects === 'all' || projects.includes(projectsOf([f]).sims[0] ?? SHARED_PROJECT)
  let part
  try {
    part = shardPlan(valueOf('--shard'), listTestFiles(root).filter(inProjects).length)
  } catch (e) {
    console.error(`unit-select: ${e.message}`)
    process.exit(2)
  }
  if (part.idle) {
    out(`unit-select: nothing to run here: ${part.idle}: OK`)
    process.exit(0)
  }
  const projArgs = projects === 'all' ? [] : projects.flatMap((p) => ['--project', p])
  const start = performance.now()
  const r = spawnSync('pnpm', ['exec', 'vitest', 'run', ...projArgs, ...part.args, ...vitestArgs], { cwd: root, stdio: 'inherit' })
  const seconds = ((performance.now() - start) / 1000).toFixed(1)
  out(`unit-select: ran projects ${projects === 'all' ? 'all' : projects.join(' ')} in ${seconds} s (exit ${r.status ?? 1})`)
  process.exit(r.status ?? 1)
}
