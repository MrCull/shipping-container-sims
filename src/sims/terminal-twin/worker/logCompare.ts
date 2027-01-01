/** What `logCompare.worker.ts` does with a message, apart from it so that Node can test it. */
import { readLog, refusalOf, type LogFile, type LogRefusal } from '../modules/eventLogFile'
import { compareLogs, type LogComparison } from '../modules/logComparison'

export interface LogRequest {
  a: LogFile
  b: LogFile
}

export type LogAnswer = { ok: true; comparison: LogComparison } | { ok: false; refusal: LogRefusal }

export async function answerLogRequest(request: LogRequest): Promise<LogAnswer> {
  let side: 'a' | 'b' | null = 'a'
  try {
    const a = await readLog(request.a)
    side = 'b'
    const b = await readLog(request.b)
    side = null
    return { ok: true, comparison: compareLogs(a, b) }
  } catch (err) {
    return { ok: false, refusal: refusalOf(side, err) }
  }
}
