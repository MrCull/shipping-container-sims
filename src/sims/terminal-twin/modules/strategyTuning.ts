/**
 * The numbers of a decision strategy that the settings offer for tuning (#652). Limits, defaults, units and descriptions are the
 * engine's own (`StrategyParamSpec`), and a value stays in the engine's unit, whatever units are on display. What is typed is kept as
 * text (`ParamTexts`) until it is a valid number, so nothing is rounded, clamped or cut short on the way to the run.
 */
import { DECISION_POINT_IDS, strategies, type DecisionPointId, type DecisionsConfig, type StrategyParamSpec } from '../engine'
import type { Formatter } from '../i18n/format'
import { t, type MessageKey } from '../i18n/messages'

/** The params on offer. One that a scenario can also set elsewhere (`PREDISPATCH_MARGIN_S`) waits until the settings can say which one counts. */
const OFFERED: Readonly<Record<string, MessageKey>> = {
  PAIRING_RADIUS_M: 'setup.decisions.param.PAIRING_RADIUS_M',
  BALANCED_FILL_M: 'setup.decisions.param.BALANCED_FILL_M',
  BALANCED_QUEUED_M: 'setup.decisions.param.BALANCED_QUEUED_M',
}

/** Typed text that is not (yet) the value in the config, by `paramKey`. */
export type ParamTexts = Record<string, string>

export const paramKey = (dp: DecisionPointId, name: string): string => `${dp}.${name}`

export const strategyOf = (decisions: DecisionsConfig, dp: DecisionPointId): string => decisions.points?.[dp]?.strategy ?? strategies[dp].default

/** A param as set by hand or by the scenario; undefined where the strategy's default counts. */
export const setParam = (decisions: DecisionsConfig, dp: DecisionPointId, name: string): number | undefined => decisions.points?.[dp]?.params?.[name]

/** A param in full, as a small difference counts too (20 is more decimals than a number has). */
export const paramNumber = (fmt: Formatter, value: number): string => fmt.number(value, 20)

/** Every param the strategy declares, offered or not. */
export function declaredParams(dp: DecisionPointId, strategy: string): Readonly<Record<string, StrategyParamSpec>> {
  return strategies[dp].strategies[strategy]?.params ?? {}
}

/** Label with the unit; a param that is not on offer goes by its engine name. */
export function paramLabel(name: string, spec: StrategyParamSpec): string {
  return t('setup.decisions.paramLabel', { name: name in OFFERED ? t(OFFERED[name]) : name, unit: spec.unit })
}

export interface TunableParam {
  name: string
  label: string
  spec: StrategyParamSpec
  /** What the field shows: the typed text, else the number in force. */
  text: string
  /** Set by hand or by the scenario, so there is something to reset. */
  changed: boolean
}

/** The params on offer for the chosen strategy of a decision point. */
export function tunableParams(decisions: DecisionsConfig, texts: ParamTexts, dp: DecisionPointId): TunableParam[] {
  return Object.entries(declaredParams(dp, strategyOf(decisions, dp)))
    .filter(([name]) => name in OFFERED)
    .map(([name, spec]) => {
      const typed = texts[paramKey(dp, name)]
      const set = setParam(decisions, dp, name)
      return { name, label: paramLabel(name, spec), spec, text: typed ?? String(set ?? spec.default), changed: typed !== undefined || set !== undefined }
    })
}

const DECIMAL = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i

/** The whole text as a number inside the range, else null. */
export function parseParam(text: string, spec: Pick<StrategyParamSpec, 'min' | 'max'>): number | null {
  const trimmed = text.trim()
  const value = DECIMAL.test(trimmed) ? Number(trimmed) : NaN
  return Number.isFinite(value) && value >= spec.min && value <= spec.max ? value : null
}

export function paramError(text: string, spec: StrategyParamSpec, fmt: Formatter): string | null {
  if (parseParam(text, spec) !== null) return null
  return t('setup.decisions.paramError', { min: paramNumber(fmt, spec.min), max: paramNumber(fmt, spec.max), unit: spec.unit })
}

/** The decisions with one param set, or without it (null: back to the strategy's default). Everything else stays as it is. */
export function withParam(decisions: DecisionsConfig, dp: DecisionPointId, name: string, value: number | null): DecisionsConfig {
  const next: DecisionsConfig = JSON.parse(JSON.stringify(decisions))
  const point = ((next.points ??= {})[dp] ??= {})
  const params = { ...point.params }
  if (value === null) delete params[name]
  else params[name] = value
  if (Object.keys(params).length > 0) point.params = params
  else delete point.params
  return next
}

/** The decisions with another strategy: it keeps only the params it declares itself, as the engine refuses any other. */
export function withStrategy(decisions: DecisionsConfig, dp: DecisionPointId, strategy: string): DecisionsConfig {
  const declared = declaredParams(dp, strategy)
  let next = decisions
  for (const name of Object.keys(decisions.points?.[dp]?.params ?? {})) if (!(name in declared)) next = withParam(next, dp, name, null)
  return { ...next, points: { ...next.points, [dp]: { ...next.points?.[dp], strategy } } }
}

/** The texts without those the strategies chosen now do not take. */
export function keptTexts(texts: ParamTexts, decisions: DecisionsConfig): ParamTexts {
  const taken = new Set(DECISION_POINT_IDS.flatMap((dp) => Object.keys(declaredParams(dp, strategyOf(decisions, dp))).map((name) => paramKey(dp, name))))
  return Object.fromEntries(Object.entries(texts).filter(([key]) => taken.has(key)))
}

/** The first field that is not a valid number, by name; null when all are. */
export function validateTuning(decisions: DecisionsConfig, texts: ParamTexts, fmt: Formatter): string | null {
  for (const dp of DECISION_POINT_IDS) {
    for (const p of tunableParams(decisions, texts, dp)) {
      const error = paramError(p.text, p.spec, fmt)
      if (error) return t('setup.decisions.paramIssue', { point: dp, label: p.label, error })
    }
  }
  return null
}
