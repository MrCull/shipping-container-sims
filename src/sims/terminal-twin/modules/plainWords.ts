/**
 * The engine's codes in plain words, for panels read by people: `waiting-for-box` is "Waiting for box", `AscRoutingToWtp`
 * is "Routing to pad". The code itself stays in the event feed, the payload and the hover text.
 */

import { isCassetteId, isRailGantryId, isRailTractorId } from '../engine'

/** Words the glossary writes another way. */
const WORDS: Record<string, string> = { wtp: 'pad', ltp: 'truck place', sts: 'STS', asc: 'yard crane', shc: 'shuttle', tos: 'TOS', eta: 'ETA', oog: 'out-of-gauge', qc: 'quay crane' }
const MACHINE = /^(Sts|Asc|Shc|Truck|Vessel|Stacker|Train)(?=[A-Z])/

const sentence = (words: string[]): string => {
  const text = words.map((w) => WORDS[w.toLowerCase()] ?? w.toLowerCase()).join(' ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** A status such as `waiting-for-box`; anything that is no such code (an id, a figure) comes back as it is. */
export function statusWords(value: string): string {
  return /^[a-z]+(-[a-z]+)*$/.test(value) ? sentence(value.split('-')) : value
}

/** What the event types about this entity begin with: "Routing to stack" needs no "yard crane" in the crane's own panel. */
export function eventMachine(of: { kind: string; id: string }): string | undefined {
  if (of.kind === 'vessel') return 'Vessel'
  if (of.id.startsWith('STS')) return 'Sts'
  if (of.id.startsWith('SHC')) return 'Shc'
  if (/-ASC\d+$/.test(of.id)) return 'Asc'
  if (/^R[SG]\d+$/.test(of.id)) return 'Stacker'
  if (/^TRAIN\d+$/.test(of.id)) return 'Train'
  return /^(TT?|CS)\d+$/.test(of.id) ? 'Truck' : undefined
}

/**
 * An event type. Its machine is left out where the panel is about that kind of machine (`about`: `Asc`, `Vessel`). The engine runs
 * a rail tractor (#600) or cassette (#602) as a truck and a rail gantry as a reach stacker; with the event's `equipment` it is named as what it is.
 */
export function eventWords(type: string, about?: string, equipment: readonly string[] = []): string {
  const machine = MACHINE.exec(type)?.[1]
  const rest = machine && machine === about ? type.slice(machine.length) : type
  const words = rest.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+|\d+/g) ?? [type]
  if (rest.startsWith('Truck') && equipment.some(isRailTractorId)) return sentence([...(equipment.some(isCassetteId) ? ['cassette'] : ['rail', 'tractor']), ...words.slice(1)])
  return sentence(rest.startsWith('Stacker') && equipment.some(isRailGantryId) ? ['rail', 'gantry', ...words.slice(1)] : words)
}
