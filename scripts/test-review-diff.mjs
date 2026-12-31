// Tests scripts/review-diff.mjs: node --test scripts/test-review-diff.mjs
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { areaOf, cut, reviewParts, splitFiles } from './review-diff.mjs'

const file = (path, body = '+x\n') => `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1 +1 @@\n${body}`

test('splits a diff by file: changed, deleted, renamed, binary, and a line that looks like a header', () => {
  const diff =
    file('src/a.ts', '+diff --git a/no b/no\n') +
    'diff --git a/old.ts b/old.ts\ndeleted file mode 100644\n--- a/old.ts\n+++ /dev/null\n@@ -1 +0,0 @@\n-x\n' +
    'diff --git a/one.ts b/two.ts\nsimilarity index 100%\nrename from one.ts\nrename to two.ts\n' +
    'diff --git a/pic.png b/pic.png\nindex 1..2 100644\nBinary files a/pic.png and b/pic.png differ\n'
  assert.deepEqual(splitFiles(diff).map((f) => [f.path, f.binary]), [['src/a.ts', false], ['old.ts', false], ['two.ts', false], ['pic.png', true]])
})

test('a name git quotes keeps its path, and a carriage return in the content starts no new file', () => {
  const diff = 'diff --git "a/docs/a\\tb.md" "b/docs/a\\tb.md"\n--- "a/docs/a\\tb.md"\n+++ "b/docs/a\\tb.md"\n@@ -1 +1 @@\n+x\rdiff --git a/no b/no\n'
  assert.deepEqual(splitFiles(diff).map((f) => f.path), ['docs/a\\tb.md'])
})

test('an area is a folder of a sim, or the first two folders elsewhere', () => {
  assert.equal(areaOf('src/sims/terminal-twin/engine/subsystems/landside.ts'), 'terminal-twin-engine')
  assert.equal(areaOf('src/sims/terminal-twin/definition.ts'), 'terminal-twin')
  assert.equal(areaOf('docs/agents/tooling.md'), 'docs-agents')
  assert.equal(areaOf('.claude/skills/pr/SKILL.md'), 'claude-skills')
  assert.equal(areaOf('AGENTS.md'), 'root')
})

test('no part is over the limit, areas are not mixed, and nothing is lost', () => {
  const big = file('src/sims/x/engine/big.ts', Array.from({ length: 300 }, (_, i) => `+line ${i}\n`).join(''))
  const files = splitFiles(big + file('src/sims/x/engine/b.ts') + file('src/sims/x/engine/c.ts') + file('docs/d.md'))
  const parts = reviewParts(files, 1000)
  assert.ok(parts.every((p) => p.text.length <= 1000))
  assert.ok(parts.length > 3)
  const text = parts.map((p) => p.text.replace(/^# .*, piece \d+ of \d+\n/gm, '')).join('')
  assert.equal(text, files.map((f) => f.text).join(''))
  assert.deepEqual(parts.at(-1).files, ['docs/d.md'])
  assert.deepEqual(reviewParts(files).map((p) => p.files.length), [3, 1])
})

test('a line longer than a part is cut, not dropped', () => {
  const pieces = cut(`a\n${'b'.repeat(25)}\nc\n`, 10)
  assert.ok(pieces.every((p) => p.length <= 10))
  assert.equal(pieces.join(''), `a\n${'b'.repeat(25)}\nc\n`)
})

test('writes the parts and the index, and refuses a used folder and a bad range', () => {
  const repo = mkdtempSync(join(tmpdir(), 'review-diff-'))
  const out = join(repo, 'out')
  const git = (...args) => assert.equal(spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: repo }).status, 0)
  const run = (...args) => spawnSync('node', [fileURLToPath(new URL('./review-diff.mjs', import.meta.url)), ...args], { cwd: repo, encoding: 'utf8' })
  git('init', '-q')
  writeFileSync(join(repo, 'a.md'), 'one\n')
  git('add', 'a.md')
  git('commit', '-qm', 'one')
  writeFileSync(join(repo, 'a.md'), 'two\n')
  git('commit', '-qam', 'two')
  assert.equal(run('HEAD~1...HEAD', out).status, 0)
  assert.deepEqual(readdirSync(out).sort(), ['01-root.diff', 'index.md'])
  assert.match(readFileSync(join(out, '01-root.diff'), 'utf8'), /-one\n\+two/)
  assert.match(run('HEAD~1...HEAD', out).stderr, /not empty/)
  assert.equal(run('nope...HEAD', join(repo, 'out2')).status, 2)
  assert.equal(run('HEAD...HEAD', join(repo, 'out3')).status, 1)
})
