#!/usr/bin/env node
/**
 * The em dash guardrail for issue and PR titles and bodies (.github/workflows/em-dash-bodies.yml). AGENTS.md bans the
 * em dash (U+2014) there too, but scripts/check-no-em-dash.mjs only scans repo files. Never blocks a merge.
 *
 *   node scripts/em-dash-bodies.mjs --event-file "$GITHUB_EVENT_PATH" --repo owner/name [--dry-run]
 *
 * Reads the issue or pull_request from the event payload. With an em dash in the title or body: creates the label
 * `style:em-dash` if missing, adds it, and writes one comment naming the lines (found by its hidden marker and updated
 * in place on later edits). Once clean: removes the label and rewrites that comment, if any, to say it is fixed.
 * Needs GITHUB_TOKEN. `--dry-run` prints the writes instead of sending them.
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
export const COMMENT_MARKER = '<!-- em-dash-bodies -->'

/** The em dash lines of a title and body: `{ where: 'title' | 'body', line, text }[]`. */
export function findInTitleAndBody({ title, body }) {
  return [
    ...findEmDashLines(title).map((f) => ({ where: 'title', ...f })),
    ...findEmDashLines(body).map((f) => ({ where: 'body', ...f })),
  ]
}

/** The comment for `findings` (empty: the fixed note). Always starts with the hidden marker. */
export function commentBody(findings, kind = 'issue') {
  if (findings.length === 0) {
    return `${COMMENT_MARKER}\nFixed: this ${kind}'s title and body no longer hold an em dash (U+2014).\n`
  }
  const lines = findings.map((f) => {
    const text = f.text.length > 200 ? `${f.text.slice(0, 200)}...` : f.text
    return `- ${f.where === 'title' ? 'title' : `body line ${f.line}`}: \`${text.replaceAll('`', "'")}\``
  })
  return [
    COMMENT_MARKER,
    `This ${kind}'s ${findings.some((f) => f.where === 'title') ? 'title or body' : 'body'} holds the em dash (U+2014), which AGENTS.md bans in issues and PR bodies. Use a comma, colon, full stop, brackets or "to":`,
    '',
    ...lines,
    '',
    `The \`${LABEL}\` label goes once the text is clean. This check never blocks a merge.`,
    '',
  ].join('\n')
}

/**
 * What to do, from the findings, the labels already on the item and whether our comment exists.
 * @returns {{ addLabel: boolean, removeLabel: boolean, comment: 'none' | 'create' | 'update' }}
 */
export function planActions({ findings, labels, hasComment }) {
  const dirty = findings.length > 0
  const labelled = labels.includes(LABEL)
  return {
    addLabel: dirty && !labelled,
    removeLabel: !dirty && labelled,
    comment: dirty ? (hasComment ? 'update' : 'create') : (hasComment ? 'update' : 'none'),
  }
}

/** The item an `issues` or `pull_request(_target)` event is about. */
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

/** Apply the guardrail to one item. `request(method, path, body)` returns parsed JSON and throws on an HTTP error. */
export async function runGuardrail({ request, repo, item }) {
  const findings = findInTitleAndBody(item)
  const comments = await request('GET', `/repos/${repo}/issues/${item.number}/comments?per_page=100`)
  const mine = (Array.isArray(comments) ? comments : []).find((c) => typeof c.body === 'string' && c.body.includes(COMMENT_MARKER))
  const plan = planActions({ findings, labels: item.labels, hasComment: Boolean(mine) })
  if (plan.addLabel) {
    try {
      await request('GET', `/repos/${repo}/labels/${encodeURIComponent(LABEL)}`)
    } catch (e) {
      if (!is404(e)) throw e
      await request('POST', `/repos/${repo}/labels`, { name: LABEL, color: LABEL_COLOR, description: LABEL_DESCRIPTION })
    }
    await request('POST', `/repos/${repo}/issues/${item.number}/labels`, { labels: [LABEL] })
  }
  if (plan.removeLabel) {
    try {
      await request('DELETE', `/repos/${repo}/issues/${item.number}/labels/${encodeURIComponent(LABEL)}`)
    } catch (e) {
      if (!is404(e)) throw e
    }
  }
  const body = commentBody(findings, item.kind)
  if (plan.comment === 'update' && mine.body !== body) await request('PATCH', `/repos/${repo}/issues/comments/${mine.id}`, { body })
  if (plan.comment === 'create') await request('POST', `/repos/${repo}/issues/${item.number}/comments`, { body })
  return { findings, plan }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2)
  const opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)
  const dryRun = args.includes('--dry-run')
  const item = itemOfEvent(JSON.parse(readFileSync(opt('--event-file'), 'utf8')))
  const request = githubRequest({ token: process.env.GITHUB_TOKEN, dryRun })
  const { findings, plan } = await runGuardrail({ request, repo: opt('--repo'), item })
  console.log(`em-dash-bodies: ${item.kind} #${item.number}: ${findings.length} em dash line(s); ${JSON.stringify(plan)}`)
}
