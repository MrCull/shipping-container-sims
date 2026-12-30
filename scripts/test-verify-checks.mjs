// Tests scripts/verify-checks.mjs: node --test scripts/test-verify-checks.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runStages } from './verify-checks.mjs'

const job = (name, code) => ({ name, command: [process.execPath, '-e', code] })

test('a failed job does not hide the others, and stops the next stage', async () => {
  const printed = []
  const failed = await runStages(
    [[job('types', 'console.log("bad type"); process.exit(2)'), job('lint', 'console.error("bad lint"); process.exit(1)'), job('repo', '')], [job('build', 'console.log("built")')]],
    { print: (s) => printed.push(s) },
  )
  assert.deepEqual(failed, ['types', 'lint'])
  const all = printed.join('\n')
  assert.match(all, /bad type\nFAIL types/)
  assert.match(all, /bad lint\nFAIL lint/)
  assert.match(all, /^ok {3}repo/m)
  assert.doesNotMatch(all, /built/)
})

test('stages run in order when all pass, and a command that does not exist fails', async () => {
  const printed = []
  assert.deepEqual(await runStages([[job('a', 'console.log("one")')], [job('b', 'console.log("two")')]], { print: (s) => printed.push(s) }), [])
  assert.match(printed.join('\n'), /one\nok {3}a[^]*two\nok {3}b/)
  assert.deepEqual(await runStages([[{ name: 'gone', command: ['no-such-command-here'] }]], { print() {} }), ['gone'])
})
