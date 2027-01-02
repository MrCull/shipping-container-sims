/** The names of crane splits and bays, as the crane study says them before, while and after it runs. */
import { vesselClass } from '../scenario/vesselClasses'
import type { ScenarioConfig } from '../scenario/types'
import { vesselBayNumber } from '../modules/locationNotation'
import type { CraneArm } from '../study/cranes'
import { t, tCount } from '../i18n/messages'
import { useStudyText } from './useStudyText'

export function useSplitText(about: () => { scenario: ScenarioConfig; vesselId: string }) {
  const { clock } = useStudyText()
  const bayName = (bay: number): string => {
    const { scenario, vesselId } = about()
    return String(vesselBayNumber(bay, vesselClass(scenario.vessels.find((v) => v.id === vesselId)!.sizeClass).bays, null)).padStart(2, '0')
  }
  function nameOf(change: CraneArm['change']): string {
    if (change === 'control') return t('study.cranes.control')
    if (change.kind === 'fewer-cranes') return tCount('study.cranes.fewer', change.cranes, { n: change.cranes })
    const move = change.kind === 'transfer' ? change.transfer : change
    const at = { bay: bayName(move.bay), from: move.fromStsId, to: move.toStsId }
    return change.kind === 'transfer' ? t('study.cranes.during', { ...at, time: clock(change.atS) }) : t('study.cranes.shift', at)
  }
  return { bayName, nameOf }
}
