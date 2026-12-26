// Run: node --test scripts/test-em-dash-bodies.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { EM_DASH, findEmDashLines } from './check-no-em-dash.mjs'
import { COMMENT_MARKER, LABEL, commentBody, findInTitleAndBody, itemOfEvent, planActions, runGuardrail } from './em-dash-bodies.mjs'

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

test('the comment starts with the marker, names each line and never holds the em dash outside quoted text', () => {
  const body = commentBody([{ where: 'title', line: 1, text: 'T' }, { where: 'body', line: 3, text: 'has `code`' }], 'pull request')
  assert.ok(body.startsWith(COMMENT_MARKER))
  assert.match(body, /This pull request's title or body holds the em dash/)
  assert.match(body, /- title: `T`/)
  assert.match(body, /- body line 3: `has 'code'`/)
  assert.ok(!body.includes(D))
  const fixed = commentBody([], 'issue')
  assert.ok(fixed.startsWith(COMMENT_MARKER))
  assert.match(fixed, /Fixed/)
})

test('planActions: label and comment once, update in place, clear when fixed', () => {
  const f = [{ where: 'body', line: 1, text: D }]
  assert.deepEqual(planActions({ findings: f, labels: [], hasComment: false }), { addLabel: true, removeLabel: false, comment: 'create' })
  assert.deepEqual(planActions({ findings: f, labels: [LABEL], hasComment: true }), { addLabel: false, removeLabel: false, comment: 'update' })
  assert.deepEqual(planActions({ findings: [], labels: [LABEL], hasComment: true }), { addLabel: false, removeLabel: true, comment: 'update' })
  assert.deepEqual(planActions({ findings: [], labels: [], hasComment: false }), { addLabel: false, removeLabel: false, comment: 'none' })
})

test('itemOfEvent reads issues, PR issues and pull_request_target payloads', () => {
  assert.deepEqual(itemOfEvent({ issue: { number: 3, title: 't', body: null, labels: [{ name: 'bug' }] } }), { number: 3, kind: 'issue', title: 't', body: '', labels: ['bug'] })
  assert.equal(itemOfEvent({ pull_request: { number: 4, title: 't', body: 'b', labels: [] } }).kind, 'pull request')
  assert.throws(() => itemOfEvent({}))
})

/** A fake GitHub API: records calls; `labelExists` false makes the label GET a 404. */
function fakeApi({ comments = [], labelExists = true } = {}) {
  const calls = []
  const request = async (method, path, body) => {
    calls.push([method, path, body])
    if (method === 'GET' && path.includes('/comments')) return comments
    if (method === 'GET' && path.includes('/labels/') && !labelExists) throw new Error(`GET ${path}: 404 Not Found`)
    return {}
  }
  return { calls, request }
}

test('runGuardrail creates the missing label, labels and comments once', async () => {
  const api = fakeApi({ labelExists: false })
  await runGuardrail({ request: api.request, repo: 'o/r', item: { number: 9, kind: 'issue', title: `a ${D} b`, body: '', labels: [] } })
  const writes = api.calls.filter((c) => c[0] !== 'GET')
  assert.deepEqual(writes.map((c) => `${c[0]} ${c[1]}`), [
    'POST /repos/o/r/labels',
    'POST /repos/o/r/issues/9/labels',
    'POST /repos/o/r/issues/9/comments',
  ])
  assert.equal(writes[0][2].name, LABEL)
  assert.deepEqual(writes[1][2], { labels: [LABEL] })
  assert.ok(writes[2][2].body.startsWith(COMMENT_MARKER))
})

test('runGuardrail on a repeated edit updates its comment in place, or writes nothing when unchanged', async () => {
  const item = { number: 9, kind: 'issue', title: 't', body: `x ${D}`, labels: [LABEL] }
  const stale = fakeApi({ comments: [{ id: 1, body: 'other' }, { id: 7, body: `${COMMENT_MARKER}\nold` }] })
  await runGuardrail({ request: stale.request, repo: 'o/r', item })
  assert.deepEqual(stale.calls.filter((c) => c[0] !== 'GET').map((c) => `${c[0]} ${c[1]}`), ['PATCH /repos/o/r/issues/comments/7'])
  const same = fakeApi({ comments: [{ id: 7, body: commentBody(findInTitleAndBody(item), 'issue') }] })
  await runGuardrail({ request: same.request, repo: 'o/r', item })
  assert.deepEqual(same.calls.filter((c) => c[0] !== 'GET'), [])
})

test('runGuardrail clears the label and marks its comment fixed once the text is clean', async () => {
  const api = fakeApi({ comments: [{ id: 7, body: `${COMMENT_MARKER}\nold` }] })
  await runGuardrail({ request: api.request, repo: 'o/r', item: { number: 9, kind: 'issue', title: 't', body: 'clean', labels: [LABEL] } })
  const writes = api.calls.filter((c) => c[0] !== 'GET')
  assert.deepEqual(writes.map((c) => `${c[0]} ${c[1]}`), ['DELETE /repos/o/r/issues/9/labels/style%3Aem-dash', 'PATCH /repos/o/r/issues/comments/7'])
  assert.match(writes[1][2].body, /Fixed/)
})

test('runGuardrail on a clean item with no history writes nothing', async () => {
  const api = fakeApi()
  await runGuardrail({ request: api.request, repo: 'o/r', item: { number: 9, kind: 'issue', title: 't', body: 'b', labels: [] } })
  assert.deepEqual(api.calls.filter((c) => c[0] !== 'GET'), [])
})

test('CLI --dry-run reads the event file and prints the writes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'em-dash-bodies-'))
  const file = join(dir, 'event.json')
  writeFileSync(file, JSON.stringify({ action: 'opened', pull_request: { number: 5, title: `x ${D} y`, body: '', labels: [] } }))
  const out = execFileSync(process.execPath, ['scripts/em-dash-bodies.mjs', '--event-file', file, '--repo', 'o/r', '--dry-run'], { encoding: 'utf8' })
  assert.match(out, /dry-run: POST \/repos\/o\/r\/issues\/5\/labels/)
  assert.match(out, /dry-run: POST \/repos\/o\/r\/issues\/5\/comments/)
  assert.match(out, /pull request #5: 1 em dash line/)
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
