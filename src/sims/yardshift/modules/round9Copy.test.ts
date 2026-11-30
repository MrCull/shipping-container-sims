/**
 * Owner round 9 review (playtest2), copy and flow seams: one name for the bonus, short result lines with every star
 * target, a tip per level, the buried-next rejection, the two-beat ready cue, the result delay, the restart
 * confirmation and the desktop key legend.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { BAY_RETURN_MS, createShift } from './engine'
import { LEVELS, levelByNumber, TUTORIAL } from './levels'
import { input, present } from './presentation'
import { WIDE_PX } from './screenLayout'
import {
  introView,
  keyLegend,
  READY_MS,
  readyBeat,
  readyLabel,
  RESTART_CONFIRM_MS,
  restartLabel,
  RESULT_DELAY_MS,
  resultView,
  screenFor,
  starTargets,
} from './screens'
import type { UiState, Viewport } from '../types/presentation'

const PHONE: Viewport = { width: 390, height: 560 }
const NONE: UiState = { selection: null }

describe('Yardshift round 9 copy', () => {
  it('A6: the bonus is called "Bonus" everywhere: no gold bonus, star bonus or star cargo', () => {
    const shift = createShift(TUTORIAL)
    shift.dispatch({ type: 'collect', from: 0 })
    shift.dispatch({ type: 'rehandle', from: 1, to: 3 })
    shift.dispatch({ type: 'collect', from: 1 })
    shift.dispatch({ type: 'collect', from: 2 })
    for (let t = 0; t < BAY_RETURN_MS; t += 100) shift.tick(100)
    expect(present(shift.state, NONE, PHONE).hint).toBe('Bonus ★ Load #4 fast for +250')
    const one = resultView({ ...shift.state, golds: 1 }, 1, LEVELS.length)
    expect(one.bonuses).toBe('1 bonus')
    expect(resultView({ ...shift.state, golds: 2 }, 1, LEVELS.length).bonuses).toBe('2 bonuses')
    const copy = [
      ...LEVELS.map((l) => l.tip),
      readFileSync(new URL('./presentation.ts', import.meta.url), 'utf8'),
      readFileSync(new URL('./screens.ts', import.meta.url), 'utf8'),
      readFileSync(new URL('../components/modals/YardScreens.vue', import.meta.url), 'utf8'),
      readFileSync(new URL('../components/ui/YardQueue.vue', import.meta.url), 'utf8'),
    ].join('\n')
    expect(copy).not.toMatch(/gold bonus|star bonus|star cargo/i)
  })

  it('A7: result lines are short (no single-word orphan), time earned reads "+n.ns earned"', () => {
    const shift = createShift(TUTORIAL)
    const r = resultView({ ...shift.state, earnedMs: 8_400, golds: 1, bestCombo: 4, score: 915, rehandles: 1 }, 1, LEVELS.length)
    expect(r.timeEarned).toBe('+8.4s earned')
    for (const line of [r.rehandles, `${r.score} · ${r.combo}`, `${r.bonuses} · ${r.timeEarned}`]) {
      expect(line.length, line).toBeLessThanOrEqual(30)
    }
  })

  it('A7: intro and the next-level preview show every star target and the limit as "fail above N"', () => {
    expect(starTargets(1, 5)).toBe('★★★ 1 rehandle · ★★ 2 · fail above 5')
    expect(starTargets(0, 7)).toBe('★★★ 0 rehandles · ★★ 1 · fail above 7')
    expect(introView(levelByNumber(2)!, 3).target).toBe('★★★ 3 rehandles · ★★ 4 · fail above 7')
    const r = resultView(createShift(TUTORIAL).state, 1, LEVELS.length, { level: levelByNumber(2)!, minRehandles: 3 })
    expect(r.next?.target).toBe('★★★ 3 rehandles · ★★ 4 · fail above 7')
  })

  it('A8: every level has its own short tip; level 13 names heavy boxes and receipts', () => {
    const tips = LEVELS.map((l) => l.tip)
    expect(new Set(tips).size).toBe(LEVELS.length)
    for (const tip of tips) expect(tip.length, tip).toBeLessThanOrEqual(60)
    expect(levelByNumber(13)!.tip).toMatch(/heavy/i)
    expect(levelByNumber(13)!.tip).toMatch(/receipt/i)
  })

  it('A9: tapping collect with the next container buried says which one is next', () => {
    const shift = createShift(levelByNumber(3)!) // #1 is at the bottom of stack 0
    const r = shift.dispatch({ type: 'collect' })
    expect(!r.ok && r.rejection.message).toBe('#1 is next: uncover it first.')
    const wrong = shift.dispatch({ type: 'collect', from: 1 })
    expect(!wrong.ok && wrong.rejection.message).toBe('#1 is next: uncover it first.')
  })

  it('A9: the collection bay tap with a stack selected gives the same message', () => {
    const shift = createShift(levelByNumber(3)!)
    const r = input({ selection: 1 }, { type: 'tap', target: { kind: 'collection' } }, shift.state)
    expect(r.action).toBeTruthy()
    const d = shift.dispatch(r.action!)
    expect(!d.ok && d.rejection.message).toBe('#1 is next: uncover it first.')
  })
})

describe('Yardshift round 9 flow seams', () => {
  it('A5: the ready cue is two beats, "Ready" then "Go", about 1.2 s', () => {
    expect(READY_MS).toBe(1200)
    expect(readyLabel(READY_MS)).toBe('Ready')
    expect(readyLabel(READY_MS * 0.6)).toBe('Ready')
    expect(readyLabel(READY_MS * 0.4)).toBe('Go')
    expect(readyLabel(1)).toBe('Go')
    expect(readyLabel(0)).toBe('')
    expect([readyBeat(READY_MS), readyBeat(READY_MS * 0.4), readyBeat(0)]).toEqual([1, 2, 0])
  })

  it('A4: the result screen waits RESULT_DELAY_MS after completion; overlays and the fail screen do not', () => {
    expect(RESULT_DELAY_MS).toBe(1200)
    expect(screenFor(null, 'complete', 600)).toBeNull()
    expect(screenFor(null, 'complete', 0)).toBe('result')
    expect(screenFor(null, 'failed', 0)).toBe('fail')
    expect(screenFor('levels', 'complete', 600)).toBe('levels')
    expect(screenFor(null, 'playing', 0)).toBeNull()
  })

  it('A10: restart asks for a second tap within 2 s', () => {
    expect(RESTART_CONFIRM_MS).toBe(2000)
    expect(restartLabel(0)).toBe('Restart')
    expect(restartLabel(1500)).toBe('Tap again to restart')
  })

  it('A11: the key legend shows on wide screens only', () => {
    expect(keyLegend(390)).toBeNull()
    expect(keyLegend(WIDE_PX)).toBe('1-9 stacks · C collect · R receipt · U undo · Esc pause')
  })
})
