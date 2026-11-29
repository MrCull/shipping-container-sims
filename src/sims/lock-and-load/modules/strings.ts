/** Every player-facing Lock & Load string, in one place (English only). Pure data and formatters. */
import type { Medal } from '../types/engine'

export const S = {
  objectiveLower: (row: string, tier: string) => `Lower onto Row ${row} · Tier ${tier}`,
  objectiveUnlock: 'Seated. Unlock to release the box',
  objectiveOffTarget: 'Not seated: lift a little and try again',
  objectiveComplete: 'Level complete',
  objectivePickUp: 'Lower the spreader onto the box',
  objectiveLockOn: 'Seated: lock on',
  objectiveLocking: 'Locking',
  objectiveLiftClear: 'Lift clear',
  objectiveNextTruck: 'Next truck on its way · move back over the lane',
  objectivePickFrom: (row: string, tier: string) => `Lower the spreader onto Row ${row} · Tier ${tier}`,
  objectiveToTruck: 'Lower onto the waiting truck',
  objectiveWaitTruck: 'Truck on its way · hold the box clear of the lane',
  hintLevel4: 'Discharge: lift the top box off the ship and land it on the waiting truck.',
  hintLevel3: 'Lower onto the box on the truck. Lock appears when you are seated.',
  hotTimer: (secs: string) => `Hot box · ${secs} s`,
  hotMissed: 'Hot bonus missed',
  hintLevel1: 'Hold ▼ or drag down to lower the reefer. Land it softly.',
  medalTarget: (medal: string, time: string) => `Target · ${medal} ${time}`,
  viewName: { split: 'Split', side: 'Side', close: 'Close', cab: 'Cab' },
  viewButton: (name: string) => `View · ${name}`,
  cabChip: 'Cab · looking down',
  sideChip: 'Side',
  lock: 'Lock',
  unlock: 'Unlock',
  rejectDone: 'The level is over',
  rejectBusy: 'Twistlocks are turning',
  rejectNotSeated: 'Not seated: lift and try again',
  rejectNotTarget: 'Land on the marked slot to unlock',
  rejectNothing: 'Nothing to lock onto',
  rejectNotTop: 'Top tier first: the box above comes off first',
  rejectPaused: 'Paused',
  rejectNoTarget: 'No target to approach',
  hintLevel2: 'Push sideways to travel. Flick up (or double-tap ▲) to lift to travel height.',
  hintSwing: 'Lift higher: a short rope swings less',
  autoTravel: 'Travel height',
  autoApproach: 'Approach height',
  paused: 'Paused',
  resume: 'Resume',
  restartLevel: 'Restart level',
  pause: 'Pause',
  medalName: { bronze: 'Bronze', silver: 'Silver', gold: 'Gold', master: 'Master' } satisfies Record<Medal, string>,
  resultTitle: 'Level complete',
  restart: 'Play again',
  nextLevel: 'Next level',
  schemeJoystick: 'Joystick',
  schemeSliders: 'Sliders',
  home: 'Home',
} as const

/** `m:ss.s`, as the prototype's timer. */
export function formatTime(t: number): string {
  const tenths = Math.floor(Math.max(0, t) * 10 + 1e-6)
  const m = Math.floor(tenths / 600)
  const s = (tenths - m * 600) / 10
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`
}
