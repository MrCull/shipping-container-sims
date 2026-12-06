#!/usr/bin/env node
// Refuse a push whose newest commit says [skip ci] while an older commit in the same push does not. GitHub reads the
// skip marker from the head commit of a push only, so a handover-only `[skip ci]` commit pushed on top of a merge skips
// CI for that merge too (spec #443: the #447 merge went out untested that way). Push the marked commit on its own.
//
// Usage: as a pre-push hook (.githooks/pre-push passes git's stdin lines `<local ref> <local sha> <remote ref>
// <remote sha>`), or `node scripts/check-skip-ci-push.mjs <range>` to check one range by hand.
// Test: node --test scripts/test-check-skip-ci-push.mjs
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

/** GitHub's skip markers, any of which in a head commit's message skips push and pull_request workflows. */
const SKIP = /\[(skip ci|ci skip|no ci|skip actions|actions skip)\]/i

export const isSkip = (message) => SKIP.test(message)

/**
 * The problem with pushing `messages` (newest first, one per commit in the push), or '' when there is none: the newest
 * is marked to skip CI and at least one older one is not.
 */
export function skipCiProblem(messages) {
  if (messages.length < 2 || !isSkip(messages[0])) return ''
  const unmarked = messages.slice(1).filter((m) => !isSkip(m))
  if (unmarked.length === 0) return ''
  const subject = (m) => m.split('\n')[0]
  return (
    `push refused: the newest commit ("${subject(messages[0])}") skips CI, and GitHub would skip it for the ` +
    `${unmarked.length} older commit(s) in this push too (first: "${subject(unmarked[0])}"). Push those first ` +
    '(git push origin HEAD~1:<branch>), then the [skip ci] commit on its own, or drop the marker.'
  )
}

const ZERO = /^0+$/

/** Commit messages of `range` (a `git rev-list` argument list), newest first. */
function messagesOf(args) {
  const out = execFileSync('git', ['log', '--format=%B%x00', ...args], { encoding: 'utf8' })
  return out.split('\0\n').map((m) => m.replace(/\0$/, '').trim()).filter((m) => m !== '')
}

/** The rev-list arguments for one pre-push line, or null for a deleted ref. */
function rangeOfLine(line) {
  const [, local, , remote] = line.trim().split(/\s+/)
  if (!local || ZERO.test(local)) return null
  return ZERO.test(remote ?? '0') ? [local, '--not', '--remotes'] : [`${remote}..${local}`]
}

function main() {
  const args = process.argv.slice(2)
  const ranges = args.length > 0 ? [args] : readFileSync(0, 'utf8').split('\n').filter((l) => l.trim()).map(rangeOfLine).filter(Boolean)
  let failed = false
  for (const range of ranges) {
    const problem = skipCiProblem(messagesOf(range))
    if (problem) {
      console.error(problem)
      failed = true
    }
  }
  process.exit(failed ? 1 : 0)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main()
