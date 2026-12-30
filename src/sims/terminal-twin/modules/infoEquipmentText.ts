/** How the all equipment page names things: each type page's own words and colours, in one shape for the three. */
import { t } from '../i18n/messages'
import type { EquipmentData } from './infoEquipment'
import type { MachineKind } from './infoPages'
import { shareOf } from './infoPeriod'
import { totalSplit as quaySplit } from './quayCranes'
import { craneStates, stateNow as craneNow } from './quayCraneText'
import { totalSplit as shuttleSplit } from './shuttles'
import { shuttleStates, stateNow as shuttleNow } from './shuttleText'
import { totalYardSplit } from './yardCranes'
import { yardActivityLabel, yardCraneName, yardCraneShort, yardStates } from './yardCraneText'

export interface EquipmentType {
  kind: MachineKind
  /** Every machine with what it is doing now, for `MachineChips`. */
  machines: { id: string; name?: string; short?: string; state: string; stateLabel: string }[]
  /** The type's time split over the period, all its machines added up, and how many are in each state now. */
  states: { id: string; label: string; value: number; now: number }[]
}

export function equipmentTypes({ quay, shuttles, yard }: EquipmentData): EquipmentType[] {
  const type = (kind: MachineKind, machines: EquipmentType['machines'], states: Omit<EquipmentType['states'][number], 'now'>[]): EquipmentType => ({
    kind,
    machines,
    states: states.map((s) => ({ ...s, now: machines.filter((m) => m.state === s.id).length })),
  })
  const named = (id: string, now: { id: string; label: string }) => ({ id, state: now.id, stateLabel: now.label })
  return [
    ...(quay ? [type('sts', quay.cranes.map((c) => named(c.id, craneNow(c))), craneStates(quaySplit(quay.cranes)))] : []),
    ...(shuttles ? [type('shc', shuttles.shuttles.map((s) => named(s.id, shuttleNow(s))), shuttleStates(shuttleSplit(shuttles.shuttles)))] : []),
    ...(yard
      ? [type('asc', yard.cranes.map((c) => ({ id: c.id, name: yardCraneName(c), short: yardCraneShort(c), state: c.now.activity, stateLabel: yardActivityLabel(c.now.activity) })), yardStates(totalYardSplit(yard.cranes), null))]
      : []),
  ]
}

/** The state each type is judged by in the page's sentence. */
const TELLS: Record<MachineKind, string> = { sts: 'box', asc: 'dig', shc: 'idle' }

/** "Quay cranes spent 35% of the last 2 hours waiting for a box. Yard cranes ...": the shares of the bars below it. */
export function equipmentLead(types: readonly EquipmentType[], periodS: number, number: (n: number) => string): string {
  const said = (['sts', 'asc', 'shc'] as const).flatMap((kind) => {
    const type = types.find((x) => x.kind === kind)
    return type ? [t(`info.all.lead.${kind}`, { share: number(shareOf(type.states, TELLS[kind])) })] : []
  })
  return [t(periodS < 7200 ? 'info.all.leadStart' : 'info.all.lead'), said.join('; ')].join(' ') + '.'
}
