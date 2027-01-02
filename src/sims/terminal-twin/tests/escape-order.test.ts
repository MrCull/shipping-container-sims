/**
 * #169: one ordered Esc. Each press closes only the topmost open thing: setup dialog, saves dialog, Run to,
 * shortcut help, the Dashboard (info window), Colour by, bay viewer, right inspector, and last the selection. The pure stack in modules/escape.ts.
 */
import { describe, expect, it } from 'vitest'
import { escapeTarget, type EscapeState, type EscapeTarget } from '../modules/escape'

const closed: EscapeState = {
  phase: 'running',
  hasScenario: true,
  loading: false,
  guideOpen: false,
  studyOpen: false,
  logCompareOpen: false,
  compareOpen: false,
  challengeOpen: false,
  savesOpen: false,
  colourByOpen: false,
  benchmarkAsk: false,
  runToOpen: false,
  hudMenuOpen: false,
  helpOpen: false,
  infoOpen: false,
  gatehouseOpen: false,
  bayViewerOpen: false,
  inspectorOpen: false,
  selected: false,
}

/** The flag each target clears when Esc closes it (what the shortcut handler does to the store). */
const CLEARS: Record<Exclude<EscapeTarget, 'setup'>, keyof EscapeState> = {
  guide: 'guideOpen',
  study: 'studyOpen',
  logCompare: 'logCompareOpen',
  compare: 'compareOpen',
  challenge: 'challengeOpen',
  saves: 'savesOpen',
  colourBy: 'colourByOpen',
  benchmarkAsk: 'benchmarkAsk',
  runTo: 'runToOpen',
  hudMenu: 'hudMenuOpen',
  help: 'helpOpen',
  info: 'infoOpen',
  gatehouse: 'gatehouseOpen',
  bayViewer: 'bayViewerOpen',
  inspector: 'inspectorOpen',
  selection: 'selected',
}

/** Presses Esc until nothing is left to close, returning the targets in press order. */
function pressUntilClear(start: EscapeState): EscapeTarget[] {
  const order: EscapeTarget[] = []
  let state = start
  for (let i = 0; i < 20; i++) {
    const target = escapeTarget(state)
    if (!target) break
    order.push(target)
    state = target === 'setup' ? { ...state, phase: 'running' } : { ...state, [CLEARS[target]]: false }
  }
  return order
}

describe('escapeTarget', () => {
  it('does nothing when nothing is open', () => {
    expect(escapeTarget(closed)).toBeNull()
  })

  it('closes the setup dialog only when a scenario is loaded to return to', () => {
    expect(escapeTarget({ ...closed, phase: 'setup', hasScenario: true })).toBe('setup')
    expect(escapeTarget({ ...closed, phase: 'setup', hasScenario: false })).toBeNull()
  })

  it('does not close the setup dialog while a scenario is still loading', () => {
    expect(escapeTarget({ ...closed, phase: 'setup', loading: true })).toBeNull()
  })

  it('closes the saves opened from the start screen, before any run', () => {
    expect(escapeTarget({ ...closed, phase: 'setup', hasScenario: false, savesOpen: true })).toBe('saves')
  })

  it('closes the guide first, over the start screen and over a run', () => {
    expect(escapeTarget({ ...closed, phase: 'setup', hasScenario: false, guideOpen: true })).toBe('guide')
    expect(pressUntilClear({ ...closed, guideOpen: true, savesOpen: true, selected: true })).toEqual(['guide', 'saves', 'selection'])
  })

  it('closes the strategy comparison before the settings it was opened from', () => {
    expect(pressUntilClear({ ...closed, phase: 'setup', compareOpen: true })).toEqual(['compare', 'setup'])
  })

  it('closes the comparison of event logs first, over the start screen and over a run', () => {
    expect(pressUntilClear({ ...closed, phase: 'setup', hasScenario: false, logCompareOpen: true })).toEqual(['logCompare'])
    expect(pressUntilClear({ ...closed, logCompareOpen: true, infoOpen: true })).toEqual(['logCompare', 'info'])
  })

  it('closes a study before the window it was opened from', () => {
    expect(pressUntilClear({ ...closed, studyOpen: true, infoOpen: true, bayViewerOpen: true })).toEqual(['study', 'info', 'bayViewer'])
  })

  it('closes the shuttle challenge before the start screen it was opened from', () => {
    expect(pressUntilClear({ ...closed, phase: 'setup', challengeOpen: true })).toEqual(['challenge', 'setup'])
  })

  it('ignores the run-view layers while the setup dialog is the one on screen', () => {
    const behindSetup = { ...closed, phase: 'setup' as const, savesOpen: true, inspectorOpen: true, selected: true }
    expect(escapeTarget(behindSetup)).toBe('setup')
    expect(pressUntilClear(behindSetup)).toEqual(['setup', 'saves', 'inspector', 'selection'])
  })

  it('closes the inspector when it is open with nothing selected (the toggle or a breakpoint)', () => {
    expect(escapeTarget({ ...closed, inspectorOpen: true })).toBe('inspector')
  })

  it('closes the selection only after the inspector is closed', () => {
    expect(escapeTarget({ ...closed, inspectorOpen: true, selected: true })).toBe('inspector')
    expect(escapeTarget({ ...closed, inspectorOpen: false, selected: true })).toBe('selection')
  })

  it('closes every open thing one press at a time, in the spec order', () => {
    const all: EscapeState = {
      phase: 'running',
      hasScenario: true,
      loading: false,
      guideOpen: true,
      studyOpen: true,
      logCompareOpen: true,
      compareOpen: true,
      challengeOpen: true,
      savesOpen: true,
      colourByOpen: true,
      benchmarkAsk: true,
      runToOpen: true,
      hudMenuOpen: true,
      helpOpen: true,
      infoOpen: true,
      gatehouseOpen: true,
      bayViewerOpen: true,
      inspectorOpen: true,
      selected: true,
    }
    expect(pressUntilClear(all)).toEqual(['guide', 'study', 'logCompare', 'compare', 'challenge', 'saves', 'benchmarkAsk', 'runTo', 'hudMenu', 'help', 'info', 'colourBy', 'gatehouse', 'bayViewer', 'inspector', 'selection'])
  })

  it('puts the popups before the bay viewer, help over them all, and both before the inspector', () => {
    expect(escapeTarget({ ...closed, colourByOpen: true, helpOpen: true, bayViewerOpen: true, inspectorOpen: true })).toBe('help')
    expect(escapeTarget({ ...closed, colourByOpen: true, bayViewerOpen: true, inspectorOpen: true })).toBe('colourBy')
    expect(escapeTarget({ ...closed, runToOpen: true, helpOpen: true, bayViewerOpen: true, inspectorOpen: true })).toBe('runTo')
    expect(escapeTarget({ ...closed, helpOpen: true, bayViewerOpen: true, inspectorOpen: true })).toBe('help')
    expect(escapeTarget({ ...closed, bayViewerOpen: true, inspectorOpen: true })).toBe('bayViewer')
  })

  it('closes the Dashboard before what it covers, and after the top bar\'s menus and help that open over it', () => {
    expect(escapeTarget({ ...closed, infoOpen: true, runToOpen: true })).toBe('runTo')
    expect(escapeTarget({ ...closed, infoOpen: true, hudMenuOpen: true })).toBe('hudMenu')
    expect(escapeTarget({ ...closed, infoOpen: true, colourByOpen: true })).toBe('info')
    expect(escapeTarget({ ...closed, infoOpen: true, helpOpen: true })).toBe('help')
    expect(escapeTarget({ ...closed, infoOpen: true, gatehouseOpen: true, bayViewerOpen: true, inspectorOpen: true, selected: true })).toBe('info')
  })

  it('puts the dialogs before the popups', () => {
    expect(escapeTarget({ ...closed, savesOpen: true, colourByOpen: true, runToOpen: true })).toBe('saves')
  })
})
