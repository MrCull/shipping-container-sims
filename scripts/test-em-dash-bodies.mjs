// Run: node --test scripts/test-em-dash-bodies.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { EM_DASH, findEmDashLines } from './check-no-em-dash.mjs'
import { LABEL, findInTitleAndBody, itemOfEvent, labelIssue } from './em-dash-bodies.mjs'

const D = '\u2014'

test('the shared detection finds em dash lines in a string, 1-based, across CRLF', () => {
  assert.equal(EM_DASH, D)
  assert.deepEqual(findEmDashLines(''), [])
  assert.deepEqual(findEmDashLines(undefined), [])
  assert.deepEqual(findEmDashLines('a - b\nc -- d'), [])
  assert.deepEqual(findEmDashLines(`ok\r\nbad ${D} line\r\nfine\n${D}`), [
    { line: 2, text: `bad ${D} line` },
    { line: 4, text: D },
  ])
})

test('the en dash and hyphen are not flagged', () => {
  assert.deepEqual(findEmDashLines('2–3, a-b'), [])
})

test('title and body findings say where they are', () => {
  assert.deepEqual(findInTitleAndBody({ title: `A ${D} B`, body: `x\ny ${D}` }), [
    { where: 'title', line: 1, text: `A ${D} B` },
    { where: 'body', line: 2, text: `y ${D}` },
  ])
  assert.deepEqual(findInTitleAndBody({ title: 'clean', body: null }), [])
})

test('itemOfEvent reads issues, PR issues and pull_request payloads', () => {
  assert.deepEqual(itemOfEvent({ issue: { number: 3, title: 't', body: null, labels: [{ name: 'bug' }] } }), { number: 3, kind: 'issue', title: 't', body: '', labels: ['bug'] })
  assert.equal(itemOfEvent({ pull_request: { number: 4, title: 't', body: 'b', labels: [] } }).kind, 'pull request')
  assert.throws(() => itemOfEvent({}))
})

/** A fake GitHub API: records the writes; `labelExists` false makes the label GET a 404. */
async function writesFor({ dirty, labels = [], labelExists = true }) {
  const writes = []
  const request = async (method, path) => {
    if (method === 'GET' && !labelExists) throw new Error(`GET ${path}: 404 Not Found`)
    if (method !== 'GET') writes.push(`${method} ${path}`)
    return {}
  }
  await labelIssue({ request, repo: 'o/r', item: { number: 9, labels }, dirty })
  return writes
}

test('an issue is labelled once, the label created when missing, and cleared when fixed; never a comment', async () => {
  const add = 'POST /repos/o/r/issues/9/labels'
  assert.deepEqual(await writesFor({ dirty: true }), [add])
  assert.deepEqual(await writesFor({ dirty: true, labelExists: false }), ['POST /repos/o/r/labels', add])
  assert.deepEqual(await writesFor({ dirty: true, labels: [LABEL] }), [])
  assert.deepEqual(await writesFor({ dirty: false, labels: [LABEL] }), ['DELETE /repos/o/r/issues/9/labels/style%3Aem-dash'])
  assert.deepEqual(await writesFor({ dirty: false }), [])
})

/** Runs the CLI dry on an event payload. */
function cli(event) {
  const file = join(mkdtempSync(join(tmpdir(), 'em-dash-bodies-')), 'event.json')
  writeFileSync(file, JSON.stringify(event))
  return spawnSync(process.execPath, ['scripts/em-dash-bodies.mjs', '--event-file', file, '--repo', 'o/r', '--dry-run'], { encoding: 'utf8' })
}

test('CLI: a PR with an em dash fails naming the line and writes nothing; a clean one passes', () => {
  const bad = cli({ pull_request: { number: 5, title: 'x', body: `ok\ny ${D}`, labels: [] } })
  assert.equal(bad.status, 1)
  assert.match(bad.stdout, /body line 2: y/)
  assert.doesNotMatch(bad.stdout, /dry-run/)
  assert.equal(cli({ pull_request: { number: 5, title: 'x', body: null, labels: [] } }).status, 0)
})

test('CLI: an issue with an em dash is labelled and does not fail', () => {
  const r = cli({ issue: { number: 6, title: `x ${D}`, body: '', labels: [] } })
  assert.equal(r.status, 0)
  assert.match(r.stdout, /dry-run: POST \/repos\/o\/r\/issues\/6\/labels/)
})

test('the repo-file check names each em dash line of a tracked file through the shared detection', () => {
  const dir = mkdtempSync(join(tmpdir(), 'em-dash-repo-'))
  execFileSync('git', ['init', '-q'], { cwd: dir })
  writeFileSync(join(dir, 'a.md'), `ok\nbad ${D} here\n`)
  execFileSync('git', ['add', 'a.md'], { cwd: dir })
  const script = fileURLToPath(new URL('./check-no-em-dash.mjs', import.meta.url))
  assert.throws(() => execFileSync(process.execPath, [script], { cwd: dir, encoding: 'utf8', stdio: 'pipe' }), (e) => {
    assert.equal(e.status, 1)
    assert.match(e.stderr, new RegExp(`a\\.md:2:bad ${D} here`))
    return true
  })
  writeFileSync(join(dir, 'a.md'), 'clean\n')
  execFileSync(process.execPath, [script], { cwd: dir })
})
