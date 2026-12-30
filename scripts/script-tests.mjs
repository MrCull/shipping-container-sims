/**
 * Runs the tests of the repo's own scripts: every `scripts/test-*.mjs` (with `node --test`) and, when the branch changes
 * `scripts/` or `.githooks/`, every `scripts/test-*.sh` (about a minute, in parallel). A new test file is found by its
 * name, so there is no list to add it to. `verify:checks` and CI both run this.
 *
 *   node scripts/script-tests.mjs [--all]     --all: the shell tests whatever changed
 *
 * SCRIPT_TESTS_BASE=<ref> sets the base (CI: HEAD^1). Otherwise it is the merge-base with origin/main; without either,
 * the shell tests run. Test: node --test scripts/test-script-tests.mjs
 */
import { spawn, spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { fileURLToPath } from 'node:url'

/** Commands whose name only looks like a test: `pnpm test:sim` and `pnpm run test:related`. */
const COMMANDS = ['test-sim.mjs', 'test-related.sh']

/** The test files among the names in `scripts/`, as repo paths. Pure. */
export function scriptTests(names) {
  const tests = names.filter((n) => /^test-.+\.(mjs|sh)$/.test(n) && !COMMANDS.includes(n)).sort()
  const ending = (end) => tests.filter((n) => n.endsWith(end)).map((n) => `scripts/${n}`)
  return { node: ending('.mjs'), shell: ending('.sh') }
}

/** Whether changed paths call for the shell tests; null (no base to compare with) does. Pure. */
export function needsShellTests(changed) {
  return changed === null || changed.some((f) => f.startsWith('scripts/') || f.startsWith('.githooks/') || f.startsWith('.claude/hooks/'))
}

function changedPaths() {
  const git = (...args) => spawnSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 26 })
  const base = process.env.SCRIPT_TESTS_BASE || git('merge-base', 'origin/main', 'HEAD').stdout.trim()
  if (!base) return null
  const diff = git('diff', '--name-only', base)
  if (diff.status !== 0) return null
  return [...diff.stdout.split('\n'), ...git('ls-files', '--others', '--exclude-standard').stdout.split('\n')].filter(Boolean)
}

/** Runs one shell test and prints its output only when it fails. */
function runShell(file) {
  return new Promise((done) => {
    const started = Date.now()
    const child = spawn('bash', [file], { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (d) => (out += d))
    child.on('error', (e) => (out += e))
    child.on('close', (code) => {
      console.log(`${code === 0 ? 'ok  ' : 'FAIL'} ${file} (${Math.round((Date.now() - started) / 1000)} s)`)
      if (code !== 0) console.log(out)
      done(code === 0)
    })
  })
}

async function main(argv) {
  const { node, shell } = scriptTests(readdirSync(fileURLToPath(new URL('.', import.meta.url))))
  let ok = spawnSync('node', ['--test', '--test-reporter=dot', ...node], { stdio: 'inherit' }).status === 0
  if (!argv.includes('--all') && !needsShellTests(changedPaths())) {
    console.log('script-tests: no script changed, shell tests not run')
  } else {
    const queue = [...shell]
    const worker = async () => {
      for (let file = queue.shift(); file; file = queue.shift()) if (!(await runShell(file))) ok = false
    }
    await Promise.all(Array.from({ length: Math.min(4, availableParallelism()) }, worker))
  }
  console.log(`script-tests: ${ok ? 'ok' : 'FAILED'}`)
  return ok ? 0 : 1
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2))
