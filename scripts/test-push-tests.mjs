// Run: node --test scripts/test-push-tests.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pushedCommits, pushPlan, TESTS } from './push-tests.mjs'

const push = { pushed: ['a1'], head: 'a1', files: ['src/sims/terminal-twin/i18n/messages.ts'], dirty: false, installed: true }

test('a push of the checked-out commit that changes the sim runs the tests', () => {
  assert.deepEqual(pushPlan(push), { run: true, why: '' })
})

test('a push that does not touch the sim, or only deletes a branch, says nothing', () => {
  assert.deepEqual(pushPlan({ ...push, files: ['docs/agents/tooling.md'] }), { run: false, why: '' })
  assert.deepEqual(pushPlan({ ...push, pushed: [] }), { run: false, why: '' })
})

test('a checkout that is not what goes out is not judged, and the reason is given', () => {
  for (const [change, why] of [[{ head: 'b2' }, /not the one checked out/], [{ dirty: true }, /uncommitted/], [{ installed: false }, /pnpm install/]]) {
    const plan = pushPlan({ ...push, ...change })
    assert.equal(plan.run, false)
    assert.match(plan.why, why)
  }
})

test('the pushed commits come from git, deletions left out', () => {
  assert.deepEqual(pushedCommits(`refs/heads/x a1 refs/heads/x 0000\n(delete) 0000 refs/heads/y b2\n`), ['a1'])
})

test('every test it names exists', () => {
  for (const file of TESTS) assert.ok(existsSync(new URL(`../${file}`, import.meta.url)), file)
})

test('the hook refuses a failing push, also after main was merged into the branch', () => {
  const dir = mkdtempSync(join(tmpdir(), 'push-tests-'))
  // a hook's GIT_* variables would point git at the real repo
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')))
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: dir, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  const write = (path, text) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  const commit = (path, text) => {
    write(path, text)
    git('add', path)
    git('commit', '-qm', path)
  }
  const push = (exit) => {
    write('node_modules/vitest/vitest.mjs', `process.exit(${exit})`)
    return spawnSync('sh', ['.githooks/pre-push'], { cwd: dir, env, encoding: 'utf8', input: `refs/heads/x ${git('rev-parse', 'HEAD')} refs/heads/x ${'0'.repeat(40)}\n` })
  }
  try {
    for (const f of ['.githooks/pre-push', 'scripts/check-skip-ci-push.mjs', 'scripts/push-tests.mjs', 'scripts/script-tests.mjs', 'scripts/unit-select.mjs', 'scripts/vitest-projects.mjs']) cpSync(new URL(`../${f}`, import.meta.url), join(dir, f), { recursive: true })
    git('init', '-qb', 'main')
    commit('a.md', 'a')
    git('checkout', '-qb', 'x')
    commit('src/sims/terminal-twin/b.ts', 'b')
    git('checkout', '-q', 'main')
    commit('c.md', 'c')
    git('update-ref', 'refs/remotes/origin/main', 'main')
    git('checkout', '-q', 'x')
    const before = push(1)
    assert.equal(before.status, 1)
    assert.match(before.stderr, /push refused/)
    git('merge', '-q', '--no-ff', '--no-edit', 'main')
    assert.equal(push(1).status, 1)
    assert.equal(push(0).status, 0)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
