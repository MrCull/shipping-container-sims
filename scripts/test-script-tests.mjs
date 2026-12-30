// Tests scripts/script-tests.mjs: node --test scripts/test-script-tests.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { needsShellTests, scriptTests } from './script-tests.mjs'

test('finds every test by its name, but not the commands named like one', () => {
  assert.deepEqual(scriptTests(['test-b.mjs', 'bg.sh', 'test-bg.sh', 'test-a.mjs', 'test-sim.mjs', 'test-related.sh', 'b.mjs']), {
    node: ['scripts/test-a.mjs', 'scripts/test-b.mjs'],
    shell: ['scripts/test-bg.sh'],
  })
})

test('shell tests run when a script or hook changed, or when there is no base', () => {
  assert.ok(needsShellTests(['scripts/bg.sh']))
  assert.ok(needsShellTests(['.githooks/pre-push']))
  assert.ok(needsShellTests(['.claude/hooks/session-start.sh']))
  assert.ok(needsShellTests(null))
  assert.ok(!needsShellTests(['src/App.vue', 'docs/agents/tooling.md']))
})

test('verify and CI run the same repo checks', () => {
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
  const { scripts } = JSON.parse(read('package.json'))
  assert.match(scripts['verify:checks'], /verify-checks\.mjs/)
  assert.match(read('scripts/verify-checks.mjs'), /'verify:repo'/)
  assert.match(scripts['verify:repo'], /script-tests\.mjs/)
  assert.match(read('.github/workflows/pr-checks.yml'), /run: pnpm run verify:repo/)
})
