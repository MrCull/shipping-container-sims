/** The events Run to can stop at (#643), and which of them a scenario can have. Pure TS. */
import { DEFAULT_DECISION_TIMEOUT_MS, type DecisionPointConfig, type EventType } from '../engine'
import type { ScenarioConfig } from '../scenario/types'

export const RUN_TO_EVENTS = { rehandle: 'RehandleRequired', train: 'TrainArrived', tosFailure: 'DecisionFailed' } as const satisfies Record<string, EventType>
export type RunToEvent = keyof typeof RUN_TO_EVENTS

/** Whether a decision point's settings let a reply go missing, fail or come too late. Built-in strategies never fail by themselves. */
function canFail({ latency, timeoutMs = DEFAULT_DECISION_TIMEOUT_MS }: DecisionPointConfig): boolean {
  if (!latency) return false
  const { delay, timeoutPct = 0, errorPct = 0 } = latency
  const slowestMs = delay?.kind === 'fixed' ? delay.ms : delay?.kind === 'uniform' ? delay.maxMs : delay?.kind === 'exponential' && delay.meanMs > 0 ? Infinity : 0
  return timeoutPct > 0 || errorPct > 0 || slowestMs >= timeoutMs
}

export function runToEventsOf(config: Pick<ScenarioConfig, 'yard' | 'rail' | 'decisions'>): RunToEvent[] {
  const has: Record<RunToEvent, boolean> = {
    rehandle: (config.yard?.blocks.length ?? 0) > 0,
    train: (config.rail?.timetable.length ?? 0) > 0,
    tosFailure: Object.values(config.decisions?.points ?? {}).some((p) => p !== undefined && canFail(p)),
  }
  return (Object.keys(RUN_TO_EVENTS) as RunToEvent[]).filter((e) => has[e])
}
