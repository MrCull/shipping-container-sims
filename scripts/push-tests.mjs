#!/usr/bin/env node
/**
 * The last step of `.githooks/pre-push`: the unit tests that hold the Terminal Twin's texts and docs together. They take
 * about two seconds and are what a push made before `pnpm run verify` has finished breaks (PRs #677 and #681 each went red on
 * one). It says so and passes when it cannot judge the push: nothing installed, another commit than the checkout's, or
 * uncommitted changes in the sim.
 *
 * Test: node --test scripts/test-push-tests.mjs
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { changedFiles, resolveBase } from './unit-select.mjs'

const SIM = 'src/sims/terminal-twin/'
export const TESTS = ['message-catalogue', 'user-guide', 'decision-points-doc', 'setup-inputs'].map((t) => `${SIM}tests/${t}.test.ts`)

/**
 * Run the tests, or why not ('' = nothing to say). Pure.
 * @param {{ pushed: string[], head: string, files: string[], dirty: boolean, installed: boolean }} push `pushed`: the commits that go out
 * @returns {{ run: boolean, why: string }}
 */
export function pushPlan({ pushed, head, files, dirty, installed }) {
  if (!pushed.length || !files.some((f) => f.startsWith(SIM))) return { run: false, why: '' }
  if (!installed) return { run: false, why: 'nothing is installed here (pnpm install)' }
  if (!pushed.includes(head)) return { run: false, why: 'the pushed commit is not the one checked out here' }
  if (dirty) return { run: false, why: 'the sim has uncommitted changes' }
  return { run: true, why: '' }
}

/** The commits named on git's pre-push lines `<local ref> <local sha> <remote ref> <remote sha>`, without deletions. */
export const pushedCommits = (stdin) => stdin.split('\n').map((l) => l.trim().split(/\s+/)[1]).filter((sha) => sha && !/^0+$/.test(sha))

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  let plan
  try {
    plan = pushPlan({
      pushed: pushedCommits(readFileSync(0, 'utf8')),
      head: git('rev-parse', 'HEAD'),
      files: changedFiles(root, resolveBase(root).sha),
      dirty: git('status', '--porcelain', '--', SIM) !== '',
      installed: existsSync(`${root}node_modules/.bin/vitest`),
    })
  } catch (e) {
    plan = { run: false, why: e.message.split('\n')[0] }
  }
  if (plan.why) console.error(`push-tests: not run, ${plan.why}`)
  if (plan.run) {
    const { status, stdout, stderr } = spawnSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', '--project', 'terminal-twin', ...TESTS], { cwd: root, encoding: 'utf8' })
    if (status !== 0) {
      console.error(`${stdout}${stderr}\npush refused: a text or doc test fails (above). Fix it, commit, and push again.`)
      process.exitCode = 1
    }
  }
}
