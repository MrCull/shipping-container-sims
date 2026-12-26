#!/usr/bin/env node
// Fail when sim code sets an audio level outside the shared gain helpers (docs/agents/app-shell.md "Volume and mute", #392). Every
// sim sound plays at its own gain times its channel's gain: `gainFor(soundGain, channel)` for a one-shot sound or a
// Web Audio gain node, `followMasterGain(element, soundGain, channel)` for an element that keeps playing, both from
// `src/stores/audio.ts` (`scaleGain(soundGain, gain)` for a pure module handed the channel gain as a getter).
//
// Scanned: `*.ts` and `*.vue` under `src/sims/`, except test code (`*.test.ts`, `*.smoke.ts` and any `tests/`
// folder, whose fake Audio classes set `volume` on purpose). Comment lines (starting `//`, `/*` or `*`) are skipped.
// Banned, each reported as file:line:
//   1. A `.volume` property assignment (`=`, `+=`, `-=`, `*=`, `/=`; not `==`) whose right side does not call
//      `gainFor(`, `scaleGain(` or `followMasterGain(`. The right side is the rest of the line, or the next non-blank
//      line when the line ends at the `=`. Only a member assignment `x.volume = ...` matches: object literal fields
//      (`{ volume: 0.5 }`), parameters and getters named `volume` do not. A `.volume` that is not an audio level (a
//      data object's cargo volume) carries `sim-audio-gain-ok` in a comment on the same line.
//   2. Any read of the audio store's `sfxMuted` or `musicMuted` aliases (the old guard pattern, `if (sfxMuted) return`):
//      gate on the channel gain instead (`audio.sfxGain === 0`, `audio.musicGain > 0`).
//
//   node scripts/check-sim-audio-gain.mjs [file...]   (no files: every tracked or untracked-but-not-ignored sim file)
//
// Test: node --test scripts/test-check-sim-audio-gain.mjs
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const VOLUME_ASSIGN = /\.volume\s*(?:[-+*/]?=)(?!=)(.*)$/
const HELPER = /\b(?:gainFor|scaleGain|followMasterGain)\s*\(/
const MUTED_ALIAS = /\b(?:sfxMuted|musicMuted)\b/
const OPT_OUT = 'sim-audio-gain-ok'

/** Whether `path` is sim source this check scans (not test code). */
export function isScanned(path) {
  const p = path.replace(/\\/g, '/')
  if (!/(^|\/)src\/sims\//.test(p)) return false
  if (!/\.(ts|vue)$/.test(p)) return false
  if (/\.(test|smoke)\.ts$/.test(p)) return false
  return !/\/tests\//.test(p)
}

/** @returns {{ line: number, rule: 'volume' | 'muted', text: string }[]} the banned patterns in `text` */
export function findViolations(text) {
  const lines = text.split('\n')
  const out = []
  lines.forEach((raw, i) => {
    const trimmed = raw.trim()
    if (trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) return
    const code = raw.replace(/\s\/\/.*$/, '')
    const m = VOLUME_ASSIGN.exec(code)
    if (m && !raw.includes(OPT_OUT)) {
      let rhs = m[1].trim()
      if (!rhs) rhs = (lines.slice(i + 1).find((l) => l.trim()) ?? '').trim()
      if (!HELPER.test(rhs)) out.push({ line: i + 1, rule: 'volume', text: trimmed })
    }
    if (MUTED_ALIAS.test(code)) out.push({ line: i + 1, rule: 'muted', text: trimmed })
  })
  return out
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  let files = process.argv.slice(2)
  if (!files.length) {
    const res = spawnSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', 'src/sims'], {
      encoding: 'utf8',
      maxBuffer: 1 << 26,
    })
    if (res.status !== 0) {
      console.error(res.stderr || 'git ls-files failed')
      process.exit(1)
    }
    files = [...new Set(res.stdout.split('\0').filter(Boolean))].filter((f) => isScanned(f) && existsSync(f))
  }
  const why = {
    volume: 'fixed volume: use gainFor / followMasterGain / scaleGain',
    muted: 'sfxMuted/musicMuted guard: gate on sfxGain / musicGain',
  }
  const bad = files.flatMap((f) => findViolations(readFileSync(f, 'utf8')).map((v) => `${f}:${v.line} ${why[v.rule]}: ${v.text}`))
  if (bad.length) {
    console.error(`Sim audio outside the shared gain helpers (docs/agents/app-shell.md "Volume and mute"; see the header of scripts/check-sim-audio-gain.mjs):\n${bad.join('\n')}`)
    process.exit(1)
  }
}
