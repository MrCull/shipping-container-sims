/**
 * When the yard canvas redraws (review round 9 B2, battery). Pure, so the decisions are unit tested; the renderer
 * (`composables/useYardCanvas.ts`) only asks. The canvas draws when what it paints changes (`canvasKey`: the clocks,
 * HUD and hint are DOM, so a clock tick alone never redraws it), and keeps a frame loop only while something moves:
 * live effects (vibration, red flash, gold glint, effects in flight) every frame, the idle cues (the next container's
 * bob and glow, the NEXT chevron) at about 30 fps. Behind any screen or while paused it draws only on a change and
 * never loops; once the shift is over it lets the effects in flight finish, then stops. The static yard (road, floor,
 * bays, gantry frame) is drawn once per `staticKey` to an offscreen canvas.
 */
import type { CraneMove } from '../store/yardshiftStore'
import type { Layout, ViewModel } from '../types/presentation'

/** Frame interval of the idle cues (ms): about 30 fps. */
export const IDLE_FRAME_MS = 33
/** Most canvas pixels per CSS pixel: a 3x phone draws at 2x (no visible loss, 44 % fewer pixels). */
export const MAX_DPR = 2

export type RedrawMode = 'live' | 'settle' | 'held'

/** `held`: a screen covers the yard or the shift is paused; `settle`: the shift is over; else `live`. */
export function redrawMode(s: { overlay: boolean; paused: boolean; playing: boolean }): RedrawMode {
  if (s.overlay || s.paused) return 'held'
  return s.playing ? 'live' : 'settle'
}

/** What the last frame animated: `live` effects, or only the `idle` cues. */
export interface FrameNeeds {
  live: boolean
  idle: boolean
}

/** Ms until the next frame, or null for none (draw again only when the canvas key changes). */
export function frameDelay(mode: RedrawMode, needs: FrameNeeds): number | null {
  if (mode === 'held') return null
  if (needs.live) return 0
  if (mode === 'live' && needs.idle) return IDLE_FRAME_MS
  return null
}

const round = (v: number, step: number) => Math.round(v / step) * step

/** Everything the canvas paints from the view-model and the crane move, as a string to compare between frames. */
export function canvasKey(vm: ViewModel, move: CraneMove | null): string {
  return JSON.stringify([
    vm.layout,
    vm.capacity,
    vm.containers.map((c) => [c.id, c.stack, c.tier, c.label, c.selected, c.next, c.colour, c.bonus, c.goldRim, c.heavy, c.glint, round(c.shake, 0.02), c.urgent]),
    vm.destinations,
    vm.receiptCargo && [vm.receiptCargo.id, vm.receiptCargo.selected, vm.receiptCargo.bonus, vm.receiptCargo.heavy, round(vm.receiptCargo.shake, 0.02), vm.receiptCargo.urgent],
    vm.incoming.status,
    vm.dimYard,
    vm.nextMarker,
    vm.bonus && [vm.bonus.id, round(vm.bonus.fraction, 0.005)],
    move && [move.from, move.to, move.progress],
  ])
}

/** The offscreen static layer's key: canvas size, pixel ratio, layout, capacity and the urgent receipt bay. */
export function staticKey(width: number, height: number, dpr: number, layout: Layout, capacity: number, urgentBay: boolean): string {
  return JSON.stringify([width, height, dpr, layout, capacity, urgentBay])
}
