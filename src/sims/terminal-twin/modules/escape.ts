/**
 * The one ordered Esc (#169). Each press closes only the topmost open thing, in this order: the guide (it lies over everything, the
 * start screen included), a what-if study, the comparison of two event logs, the strategy comparison and the shuttle challenge, the setup dialog, the saves
 * dialog, the benchmark's question, the Run to popup, the open HUD menu (display, overlays, speeds), shortcut help, the Dashboard (the info window), the Colour by popup, the gatehouse bookings, the bay viewer, the right inspector, and
 * last the selection. Pure: the shortcut composable reads the store into an `EscapeState` and clears the target it names.
 */

export type EscapeTarget = 'guide' | 'study' | 'logCompare' | 'compare' | 'challenge' | 'setup' | 'saves' | 'benchmarkAsk' | 'runTo' | 'hudMenu' | 'help' | 'info' | 'colourBy' | 'gatehouse' | 'bayViewer' | 'inspector' | 'selection'

export interface EscapeState {
  /** The UI phase: the setup dialog replaces the run view while it is `setup`. */
  phase: 'setup' | 'running'
  hasScenario: boolean
  /** A scenario is loading: the setup dialog cannot be dismissed meanwhile. */
  loading: boolean
  guideOpen: boolean
  /** A what-if study lies over the run or the final report. */
  studyOpen: boolean
  /** The comparison of two event logs lies over the start screen or the final report. */
  logCompareOpen: boolean
  /** The comparison of two strategies lies over the start screen or the settings. */
  compareOpen: boolean
  /** The shuttle challenge lies over the start screen. */
  challengeOpen: boolean
  savesOpen: boolean
  colourByOpen: boolean
  /** The performance panel asks whether the benchmark may replace the run. */
  benchmarkAsk: boolean
  runToOpen: boolean
  hudMenuOpen: boolean
  helpOpen: boolean
  infoOpen: boolean
  gatehouseOpen: boolean
  bayViewerOpen: boolean
  inspectorOpen: boolean
  selected: boolean
}

/** The thing one Esc press closes, or null when nothing is open. */
export function escapeTarget(s: EscapeState): EscapeTarget | null {
  if (s.guideOpen) return 'guide'
  if (s.studyOpen) return 'study'
  if (s.logCompareOpen) return 'logCompare'
  if (s.compareOpen) return 'compare'
  if (s.challengeOpen) return 'challenge'
  // the start screen opens the saves over itself
  if (s.savesOpen && !s.hasScenario) return 'saves'
  if (s.phase === 'setup') return s.hasScenario && !s.loading ? 'setup' : null
  if (s.savesOpen) return 'saves'
  if (s.benchmarkAsk) return 'benchmarkAsk'
  if (s.runToOpen) return 'runTo'
  if (s.hudMenuOpen) return 'hudMenu'
  if (s.helpOpen) return 'help'
  if (s.infoOpen) return 'info'
  if (s.colourByOpen) return 'colourBy'
  if (s.gatehouseOpen) return 'gatehouse'
  if (s.bayViewerOpen) return 'bayViewer'
  if (s.inspectorOpen) return 'inspector'
  if (s.selected) return 'selection'
  return null
}
