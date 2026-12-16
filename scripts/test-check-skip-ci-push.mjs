// Tests for scripts/check-skip-ci-push.mjs: node --test scripts/test-check-skip-ci-push.mjs
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { isSkip, skipCiProblem } from './check-skip-ci-push.mjs'

const script = resolve('scripts/check-skip-ci-push.mjs')

test('every GitHub skip marker counts, in any case, anywhere in the message', () => {
  for (const m of ['x [skip ci]', '[ci skip] x', 'x [no ci]', 'x [skip actions]', 'x [actions skip]', 'x [SKIP CI]', 'x\n\nbody [skip ci]']) {
    assert.ok(isSkip(m), m)
  }
  assert.ok(!isSkip('skip ci without brackets'))
})

test('a [skip ci] commit on top of an unmarked one is a problem naming both', () => {
  const problem = skipCiProblem(['handover: #447 merged [skip ci]', "Merge branch 'tt/447'"])
  assert.match(problem, /handover: #447 merged \[skip ci\]/)
  assert.match(problem, /Merge branch 'tt\/447'/)
})

test('a lone [skip ci] commit, an unmarked tip, or an all-marked push is fine', () => {
  assert.equal(skipCiProblem(['handover [skip ci]']), '')
  assert.equal(skipCiProblem(['feat: x', 'handover [skip ci]']), '')
  assert.equal(skipCiProblem(['b [skip ci]', 'a [skip ci]']), '')
  assert.equal(skipCiProblem([]), '')
})

function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'skip-ci-'))
  const git = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' }).trim()
  git('init', '-q')
  git('config', 'user.email', 't@example.com')
  git('config', 'user.name', 't')
  const commit = (msg) => {
    writeFileSync(join(dir, 'f'), msg)
    git('add', 'f')
    git('commit', '-qm', msg)
    return git('rev-parse', 'HEAD')
  }
  return { dir, commit }
}

test('pre-push stdin: refuses a range whose tip skips CI over real work, passes otherwise', () => {
  const { dir, commit } = repo()
  const base = commit('base')
  commit('feat: real work')
  const tip = commit('handover [skip ci]')
  const run = (line) => spawnSync('node', [script], { cwd: dir, input: line, encoding: 'utf8' })
  const bad = run(`refs/heads/b ${tip} refs/heads/b ${base}\n`)
  assert.equal(bad.status, 1)
  assert.match(bad.stderr, /push refused/)
  const later = commit('feat: later')
  const ok = run(`refs/heads/b ${later} refs/heads/b ${base}\n`)
  assert.equal(ok.status, 0, ok.stderr)
  const deleted = run(`(delete) ${'0'.repeat(40)} refs/heads/b ${base}\n`)
  assert.equal(deleted.status, 0, deleted.stderr)
})

test('range argument: one range checked by hand', () => {
  const { dir, commit } = repo()
  const base = commit('base')
  commit('feat: real work')
  commit('handover [skip ci]')
  assert.equal(spawnSync('node', [script, `${base}..HEAD`], { cwd: dir, encoding: 'utf8' }).status, 1)
  assert.equal(spawnSync('node', [script, 'HEAD~1..HEAD'], { cwd: dir, encoding: 'utf8' }).status, 0)
})
