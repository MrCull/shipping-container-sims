/** The dev server ignores other agents' worktrees and build output (Yardshift round 9: a build elsewhere reloaded the game). */
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { DEV_WATCH_IGNORED } from '../../vite.config'

describe('dev server watch', () => {
  it('ignores the worktrees under this checkout (not its own files) and the smoke and screenshot output folders', () => {
    const root = fileURLToPath(new URL('../..', import.meta.url)).replaceAll('\\', '/').replace(/\/$/, '')
    expect(DEV_WATCH_IGNORED).toEqual(
      expect.arrayContaining([`${root}/.claude/worktrees/**`, '**/.smoke-dist/**', '**/.smoke-build/**', '**/.screenshots/**']),
    )
    expect(DEV_WATCH_IGNORED).not.toContain('**/.claude/worktrees/**')
  })
})
