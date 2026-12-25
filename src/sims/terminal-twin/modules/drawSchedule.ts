/**
 * Draws less while nothing moves: with the sim paused, the camera still and no input for a moment, the picture is the
 * same frame after frame, so it is drawn a few times a second instead of sixty. Not zero: a model that finishes loading
 * or a changed label still shows within `IDLE_INTERVAL_MS`. Saves battery and fan noise; the frame update itself still runs.
 */

/** Still for this long before drawing slows down (ms): longer than any fade or camera easing. */
export const IDLE_AFTER_MS = 1000
export const IDLE_INTERVAL_MS = 250

export class DrawSchedule {
  private activeAt = -Infinity
  private drawnAt = -Infinity
  /** Drawing is slowed down (as of the last `due`). */
  idle = false

  /** Something may have changed the picture: draw every frame again for a while. */
  wake(nowMs: number): void {
    this.activeAt = nowMs
  }

  /** Whether to draw this frame. `moving`: the sim plays or the camera moved. */
  due(nowMs: number, moving: boolean): boolean {
    if (moving) this.wake(nowMs)
    this.idle = nowMs - this.activeAt >= IDLE_AFTER_MS
    if (this.idle && nowMs - this.drawnAt < IDLE_INTERVAL_MS) return false
    this.drawnAt = nowMs
    return true
  }
}
