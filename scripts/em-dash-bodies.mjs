#!/usr/bin/env node
/**
 * The em dash guardrail for issue and PR titles and bodies (.github/workflows/em-dash-bodies.yml). AGENTS.md bans the
 * em dash (U+2014) there too, but scripts/check-no-em-dash.mjs only scans repo files.
 *
 *   node scripts/em-dash-bodies.mjs --event-file "$GITHUB_EVENT_PATH" --repo owner/name [--dry-run]
 *
 * Reads the issue or pull_request from the event payload and prints each em dash line. A PR fails (exit 1) until its text
 * is clean, and nothing is written to it. An issue has no checks, so it gets the label `style:em-dash` (created if
 * missing), removed once clean. It never comments: GitHub emails a comment to everyone on the item.
 * Issues need GITHUB_TOKEN. `--dry-run` prints the writes instead of sending them.
 *
 * Test: node --test scripts/test-em-dash-bodies.mjs
 */
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { findEmDashLines } from './check-no-em-dash.mjs'
import { githubRequest } from './smoke-ci.mjs'

export const LABEL = 'style:em-dash'
export const LABEL_COLOR = 'd93f0b'
export const LABEL_DESCRIPTION = 'Title or body holds an em dash (U+2014); AGENTS.md bans it'

/** The em dash lines of a title and body: `{ where: 'title' | 'body', line, text }[]`. */
export function findInTitleAndBody({ title, body }) {
  return [
    ...findEmDashLines(title).map((f) => ({ where: 'title', ...f })),
    ...findEmDashLines(body).map((f) => ({ where: 'body', ...f })),
  ]
}

/** The item an `issues` or `pull_request` event is about. */
export function itemOfEvent(event) {
  const pr = event.pull_request
  const it = pr ?? event.issue
  if (!it) throw new Error('em-dash-bodies: the event has no issue or pull_request')
  return {
    number: it.number,
    kind: pr || it.pull_request ? 'pull request' : 'issue',
    title: it.title ?? '',
    body: it.body ?? '',
    labels: (it.labels ?? []).map((l) => (typeof l === 'string' ? l : l.name)),
  }
}

const is404 = (e) => /: 404 /.test(String(e?.message))

/** Set or clear the label on one issue. `request(method, path, body)` returns parsed JSON and throws on an HTTP error. */
export async function labelIssue({ request, repo, item, dirty }) {
  const labelled = item.labels.includes(LABEL)
  if (dirty && !labelled) {
    try {
      await request('GET', `/repos/${repo}/labels/${encodeURIComponent(LABEL)}`)
    } catch (e) {
      if (!is404(e)) throw e
      await request('POST', `/repos/${repo}/labels`, { name: LABEL, color: LABEL_COLOR, description: LABEL_DESCRIPTION })
    }
    await request('POST', `/repos/${repo}/issues/${item.number}/labels`, { labels: [LABEL] })
  }
  if (!dirty && labelled) {
    try {
      await request('DELETE', `/repos/${repo}/issues/${item.number}/labels/${encodeURIComponent(LABEL)}`)
    } catch (e) {
      if (!is404(e)) throw e
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2)
  const opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)
  const item = itemOfEvent(JSON.parse(readFileSync(opt('--event-file'), 'utf8')))
  const findings = findInTitleAndBody(item)
  for (const f of findings) console.log(`${f.where === 'title' ? 'title' : `body line ${f.line}`}: ${f.text}`)
  console.log(`em-dash-bodies: ${item.kind} #${item.number}: ${findings.length} em dash line(s)`)
  if (item.kind === 'issue') {
    const request = githubRequest({ token: process.env.GITHUB_TOKEN, dryRun: args.includes('--dry-run') })
    await labelIssue({ request, repo: opt('--repo'), item, dirty: findings.length > 0 })
  } else if (findings.length > 0) {
    console.error('Use a comma, colon, full stop, brackets or "to" instead, then save the PR text: the check runs again.')
    process.exitCode = 1
  }
}
