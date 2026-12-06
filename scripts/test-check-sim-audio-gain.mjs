import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { findViolations, isScanned } from './check-sim-audio-gain.mjs'

test('flags a fixed volume assignment and each compound form, with its line', () => {
  const text = ['const a = new Audio(url)', 'a.volume = 0.4', 'a.volume *= 0.5', 'a.volume -= 0.1', 'el.volume = base * gain'].join('\n')
  assert.deepEqual(
    findViolations(text).map((v) => [v.line, v.rule]),
    [
      [2, 'volume'],
      [3, 'volume'],
      [4, 'volume'],
      [5, 'volume'],
    ],
  )
})

test('flags reads of the sfxMuted / musicMuted aliases', () => {
  const text = ['if (audio.sfxMuted) return', 'const { musicMuted } = storeToRefs(store)', 'watch(() => store.musicMuted, f)'].join('\n')
  assert.deepEqual(
    findViolations(text).map((v) => [v.line, v.rule]),
    [
      [1, 'muted'],
      [2, 'muted'],
      [3, 'muted'],
    ],
  )
})

test('passes the shared helpers, including a right side on the next line', () => {
  const text = [
    "a.volume = audioStore.gainFor(SFX_VOLUME, 'sfx')",
    'a.volume = scaleGain(base, gain())',
    'a.volume =',
    "  store.gainFor(0.3, 'music')",
    "stop = followMasterGain(el, 0.3, 'music')",
    'if (audioStore.sfxGain === 0) return',
  ].join('\n')
  assert.deepEqual(findViolations(text), [])
})

test('ignores comparisons, object literal fields, comments and the opt-out marker', () => {
  const text = [
    'if (a.volume == 0) return',
    'if (a.volume === 0) return',
    'const cue = { key: "x", volume: 0.5 }',
    '// a.volume = 0.4 (old way)',
    ' * the old sfxMuted guard',
    'hold.volume = 12 // sim-audio-gain-ok: cargo volume in m3',
  ].join('\n')
  assert.deepEqual(findViolations(text), [])
})

test('scans sim source only, never test code', () => {
  assert.equal(isScanned('src/sims/box-empire/composables/useAudio.ts'), true)
  assert.equal(isScanned('src/sims/box-empire/components/X.vue'), true)
  assert.equal(isScanned('src/sims/yardshift/composables/useYardMusic.test.ts'), false)
  assert.equal(isScanned('src/sims/terminal-twin/tests/browser/x.smoke.ts'), false)
  assert.equal(isScanned('src/sims/terminal-twin/tests/delta.ts'), false)
  assert.equal(isScanned('src/stores/audio.ts'), false)
  assert.equal(isScanned('src/sims/x/README.md'), false)
})

test('CLI: exits 1 naming file and line for a violation, exits 0 for helper calls', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sim-audio-gain-'))
  mkdirSync(join(dir, 'src/sims/demo'), { recursive: true })
  const ok = join(dir, 'src/sims/demo/ok.ts')
  const bad = join(dir, 'src/sims/demo/bad.ts')
  writeFileSync(ok, "a.volume = store.gainFor(0.4, 'sfx')\n")
  writeFileSync(bad, "const a = new Audio(u)\na.volume = 0.4\nif (store.musicMuted) a.pause()\n")
  execFileSync(process.execPath, ['scripts/check-sim-audio-gain.mjs', ok])
  let err = null
  try {
    execFileSync(process.execPath, ['scripts/check-sim-audio-gain.mjs', ok, bad], { stdio: 'pipe', encoding: 'utf8' })
  } catch (e) {
    err = e
  }
  assert.ok(err)
  assert.equal(err.status, 1)
  assert.match(err.stderr, /bad\.ts:2 fixed volume/)
  assert.match(err.stderr, /bad\.ts:3 sfxMuted\/musicMuted guard/)
  assert.doesNotMatch(err.stderr, /ok\.ts/)
})
