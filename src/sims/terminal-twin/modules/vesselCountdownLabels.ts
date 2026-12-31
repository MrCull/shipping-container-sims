/**
 * Floating status labels over vessels (#126, #427): "ONE Clarity" over "Mooring · 24:52" while waiting for berth or mooring (a
 * vessel that has not arrived is not in the scene, so has no label), then "Working · 412 / 1,800" over a thin
 * progress bar (`--tt-data-active`, the Bay Viewer's progress green) from the first move until it departs. Colours come from the skin tokens (`--tt-*` on `.terminal-twin`); the
 * canvas is redrawn only when the text changes. Three.js objects stay out of Vue reactivity.
 */
import * as THREE from 'three'
import { t } from '../i18n/messages'
import { entityBounds } from './picking'
import type { SceneModel } from './sceneModel'
import { buildVesselStatus, formatCountdown, vesselStatusInputFromModel, type MovesCount, type VesselLabel } from './vesselStatus'
import { defaultNumberFormat } from '../i18n/format'

const W_PX = 360
const H_PX = 104
const W_M = 40
const H_M = (W_M * H_PX) / W_PX

/** What one label says now (dev API `scene().vesselLabels`). */
export interface VesselLabelState {
  id: string
  phase: string
  countdownS: number | null
  /** Moves done and total from the first move on (#427), null before. */
  moves: MovesCount | null
  text: string
}

/** The second line of the label: what the ship is doing; `fmt` is the UI locale's number format (`Formatter.number`, GLOSSARY "Display settings"). */
export function vesselLabelStatus(label: VesselLabel, fmt: (n: number) => string = defaultNumberFormat): string {
  const phase = t(`vesselStatus.phase.${label.phase}`)
  if (label.moves) return t('vesselStatus.labelMoves', { phase, done: fmt(label.moves.done), total: fmt(label.moves.total) })
  return label.countdownS === null ? t('vesselStatus.labelNoCountdown', { phase }) : t('vesselStatus.label', { phase, countdown: formatCountdown(label.countdownS) })
}

const labelText = (name: string, status: string): string => `${name} · ${status}`

function token(name: string, fallback: string): string {
  try {
    const el = document.querySelector('.terminal-twin') ?? document.documentElement
    return getComputedStyle(el).getPropertyValue(name).trim() || fallback
  } catch {
    return fallback
  }
}

interface Entry {
  sprite: THREE.Sprite
  canvas: HTMLCanvasElement
  texture: THREE.CanvasTexture
  text: string
}

export class VesselCountdownLabels {
  readonly group = new THREE.Group()
  private entries = new Map<string, Entry>()
  private shown: VesselLabelState[] = []
  private colours: { fill: string; stroke: string; ink: string; bar: string; track: string } | null = null
  private coloursTheme = ''

  constructor(private readonly model: SceneModel) {}

  private entry(id: string): Entry {
    let e = this.entries.get(id)
    if (e) return e
    const canvas = document.createElement('canvas')
    canvas.id = 'tt-vessel-label' // the menu pictures leave these out (scripts/tt-menu-art.mjs)
    canvas.width = W_PX
    canvas.height = H_PX
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false }))
    sprite.scale.set(W_M, H_M, 1)
    sprite.renderOrder = 11
    sprite.visible = false
    sprite.name = `countdown:${id}`
    this.group.add(sprite)
    e = { sprite, canvas, texture, text: '' }
    this.entries.set(id, e)
    return e
  }

  private draw(e: Entry, name: string, status: string, moves: VesselLabel['moves']): void {
    // re-read when the skin's theme changes (store/themeStore.ts puts it on <html>)
    const theme = (typeof document === 'undefined' ? undefined : document.documentElement?.dataset?.ttTheme) ?? ''
    if (!this.colours || this.coloursTheme !== theme) {
      this.colours = {
        fill: token('--tt-surface', '#121a26'),
        stroke: token('--tt-accent', '#5eb0ff'),
        ink: token('--tt-text', '#e9eef6'),
        bar: token('--tt-data-active', '#27a36a'),
        track: token('--tt-border', '#2a3546'),
      }
      this.coloursTheme = theme
    }
    const ctx = e.canvas.getContext('2d')
    if (ctx) {
      ctx.clearRect(0, 0, W_PX, H_PX)
      ctx.fillStyle = this.colours.fill
      ctx.fillRect(0, 0, W_PX, H_PX)
      ctx.strokeStyle = this.colours.stroke
      ctx.lineWidth = 4
      ctx.strokeRect(2, 2, W_PX - 4, H_PX - 4)
      ctx.fillStyle = this.colours.ink
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      const barH = moves ? 8 : 0
      const lift = moves ? 5 : 0
      ctx.font = '700 32px sans-serif'
      ctx.fillText(name, W_PX / 2, 31 - lift, W_PX - 20)
      ctx.font = '500 29px sans-serif'
      ctx.fillText(status, W_PX / 2, 72 - lift, W_PX - 20)
      if (moves) {
        const x = 14
        const w = W_PX - 28
        const y = H_PX - barH - 10
        ctx.fillStyle = this.colours.track
        ctx.fillRect(x, y, w, barH)
        ctx.fillStyle = this.colours.bar
        ctx.fillRect(x, y, moves.total > 0 ? (w * Math.min(moves.done, moves.total)) / moves.total : 0, barH)
      }
    }
    e.texture.needsUpdate = true
    e.text = labelText(name, status)
  }

  update(time: number, fmt: (n: number) => string = defaultNumberFormat): void {
    const shown: VesselLabelState[] = []
    for (const id of this.model.vesselIds) {
      const existing = this.entries.get(id)
      const view = buildVesselStatus(vesselStatusInputFromModel(this.model, id, time), time)
      const b = view.label && view.phase !== 'approaching' ? entityBounds(this.model, id, time) : null
      if (!view.label || !b) {
        if (existing) existing.sprite.visible = false
        continue
      }
      const entry = existing ?? this.entry(id)
      const name = this.model.config.vessels.find((v) => v.id === id)?.name ?? id
      const status = vesselLabelStatus(view.label, fmt)
      const text = labelText(name, status)
      if (entry.text !== text) this.draw(entry, name, status, view.label.moves)
      entry.sprite.position.set(b.x, b.y + b.sy / 2 + H_M, b.z)
      entry.sprite.visible = true
      shown.push({ id, phase: view.phase, countdownS: view.label.countdownS, moves: view.label.moves ?? null, text })
    }
    this.shown = shown
  }

  states(): VesselLabelState[] {
    return this.shown.map((s) => ({ ...s }))
  }

  dispose(): void {
    for (const e of this.entries.values()) {
      e.texture.dispose()
      e.sprite.material.dispose()
    }
    this.entries.clear()
  }
}
