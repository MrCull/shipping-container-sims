/**
 * GPU time per drawn frame, from `EXT_disjoint_timer_query_webgl2`. At the display's refresh cap every build shows the
 * same fps, so this is the only number that shows what a graphics change costs. Results arrive a few frames late:
 * `begin` / `end` go around a draw, `take` returns what has arrived since the last call. Used while a benchmark runs.
 */
const TIME_ELAPSED_EXT = 0x88bf
const GPU_DISJOINT_EXT = 0x8fbb
/** Queries in flight at most: a driver that never answers must not pile them up. */
const MAX_PENDING = 32

export type TimerGl = Pick<
  WebGL2RenderingContext,
  'getExtension' | 'createQuery' | 'deleteQuery' | 'beginQuery' | 'endQuery' | 'getQueryParameter' | 'getParameter' | 'QUERY_RESULT' | 'QUERY_RESULT_AVAILABLE'
>

export class GpuFrameTimer {
  readonly supported: boolean
  private readonly pending: WebGLQuery[] = []
  private open: WebGLQuery | null = null
  private times: number[] = []

  constructor(private readonly gl: TimerGl) {
    this.supported = gl.getExtension('EXT_disjoint_timer_query_webgl2') !== null
  }

  begin(): void {
    if (!this.supported || this.open) return
    this.collect()
    if (this.pending.length >= MAX_PENDING) return
    this.open = this.gl.createQuery()
    if (this.open) this.gl.beginQuery(TIME_ELAPSED_EXT, this.open)
  }

  end(): void {
    if (!this.open) return
    this.gl.endQuery(TIME_ELAPSED_EXT)
    this.pending.push(this.open)
    this.open = null
  }

  /** The GPU ms of each frame that has answered since the last call, oldest first; null where the browser cannot tell. */
  take(): number[] | null {
    if (!this.supported) return null
    this.collect()
    const out = this.times
    this.times = []
    return out
  }

  private collect(): void {
    // a clock change or a GPU reset makes every query in flight meaningless; reading the flag clears it
    const disjoint = this.gl.getParameter(GPU_DISJOINT_EXT) === true
    while (this.pending.length > 0 && this.gl.getQueryParameter(this.pending[0], this.gl.QUERY_RESULT_AVAILABLE)) {
      const query = this.pending.shift()!
      if (!disjoint) this.times.push(Number(this.gl.getQueryParameter(query, this.gl.QUERY_RESULT)) / 1e6)
      this.gl.deleteQuery(query)
    }
  }
}
