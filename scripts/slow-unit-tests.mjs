/**
 * A vitest reporter (vitest.config.ts): one `NEAR TIMEOUT` line for each passed test that used over half of its time limit,
 * and a warning on the run in CI. Such a test fails by itself on a slower machine: one reached 50 of its 60 s on main
 * unseen, and then stopped another PR (#617). Never fails a run.
 *
 * Test: node --test scripts/test-slow-unit-tests.mjs
 */
/** The share of its limit from which a test is named. */
const SHARE = 0.5

/** The line for one finished test, or null. Pure. */
export function nearTimeout({ file, name, state, durationMs, timeoutMs }) {
  if (state !== 'passed' || !timeoutMs || durationMs <= timeoutMs * SHARE) return null
  return `NEAR TIMEOUT: ${file} > ${name}: ${Math.round(durationMs / 1000)} s of its ${Math.round(timeoutMs / 1000)} s`
}

export default class SlowUnitTests {
  lines = []

  onTestCaseResult(test) {
    const line = nearTimeout({
      file: test.module.relativeModuleId,
      name: test.fullName,
      state: test.result().state,
      durationMs: test.diagnostic()?.duration ?? 0,
      timeoutMs: test.options.timeout ?? test.project.config.testTimeout,
    })
    if (line) this.lines.push(line)
  }

  onTestRunEnd() {
    for (const line of this.lines) console.log(process.env.GITHUB_ACTIONS === 'true' ? `::warning::${line}` : line)
    this.lines = []
  }
}
