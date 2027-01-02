/** A built-in strategy behind the same contract as the service (#666): the other arm of a parity check. */
import type { DecisionHandler, ShcDispatchReply, SimQuery } from '../engine'
import { DECISION_POINT, replyEnvelope } from './contract'
import type { Transport } from './recorder'

/** The strategy sees the message as the service would: it went through JSON, and there is no engine to look into. */
const NO_ENGINE = new Proxy({}, {
  get() {
    throw new Error('a shcDispatch strategy behind the contract has only the request')
  },
}) as SimQuery

export function inProcessTransport(strategy: DecisionHandler<typeof DECISION_POINT>): Transport {
  return (envelope, on) => {
    const sent = JSON.parse(JSON.stringify(envelope)) as typeof envelope
    const reply = strategy({ correlationId: sent.correlationId, decisionPoint: DECISION_POINT, version: sent.decisionVersion, t: sent.simTimeS, payload: sent.request }, NO_ENGINE) as ShcDispatchReply
    on.reply({ status: 200, contentType: 'application/json', body: JSON.stringify(replyEnvelope(sent, reply)) })
    return () => {}
  }
}
