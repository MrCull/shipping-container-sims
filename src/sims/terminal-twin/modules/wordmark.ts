/**
 * The shipping lines' wordmarks for the close-up and hero lettering, set as the livery atlas sets them (typeface, letter
 * spacing, slant, size and place), so a name does not change as the camera comes close. The fonts in `assets/fonts/` are
 * the generator's open-licence typefaces (licences: `assets/generators/fonts/`) cut down to the letters of the wordmarks (about 1 to 4 KB each):
 * `pyftsubset <font>.ttf --text=<letters> --flavor=woff2 --layout-features=kern` (`tests/box-paint.test.ts` checks a font exists per typeface).
 */
import atlas from '../assets/models/containers/livery-atlas.json'

const FONT_URLS: Record<string, string> = {
  'Archivo-ExtraBold': new URL('../assets/fonts/Archivo-ExtraBold.woff2', import.meta.url).href,
  'LibreBaskerville-Bold': new URL('../assets/fonts/LibreBaskerville-Bold.woff2', import.meta.url).href,
  'Montserrat-ExtraBold': new URL('../assets/fonts/Montserrat-ExtraBold.woff2', import.meta.url).href,
  'Montserrat-SemiBold': new URL('../assets/fonts/Montserrat-SemiBold.woff2', import.meta.url).href,
}
export const WORDMARK_TYPEFACES = Object.keys(FONT_URLS)
const familyOf = (typeface: string): string => `tt-${typeface}`

/** Loads the wordmark fonts. Never fails: without one the lettering falls back to Arial. */
export async function loadWordmarkFonts(): Promise<void> {
  if (typeof FontFace === 'undefined' || typeof document === 'undefined') return
  await Promise.allSettled(
    Object.entries(FONT_URLS).map(async ([typeface, url]) => {
      document.fonts.add(await new FontFace(familyOf(typeface), `url(${url})`).load())
    }),
  )
}

/** Share of a long side the wordmark fills at most (`_draw_tile` in liveries.py): width on a 40 ft and a 20 ft box, height, and its centre from the top. */
const FIT = { long: 0.62, short: 0.78, height: 0.36, centreY: 0.52 }
/** Glyphs are laid out at this size (px) and scaled: browsers round the metrics of the sub-pixel sizes a face in metres needs. */
const LAYOUT_PX = 100

/**
 * Draws the wordmark of `line` on a long side of `L` x `H` metres (y down). Returns its box in metres, or null when there
 * is nothing to draw.
 */
export function drawWordmark(ctx: CanvasRenderingContext2D, line: string, L: number, H: number, ink: string): { x: number; y: number; w: number; h: number } | null {
  if (!line) return null
  const livery = atlas.liveries.find((l) => l.line === line)
  const word = livery?.wordmark || line
  const spacing = livery?.spacing ?? 1
  const shear = livery?.shear ?? 0
  ctx.save()
  ctx.font = `800 ${LAYOUT_PX}px ${livery ? `"${familyOf(livery.typeface)}", ` : ''}Arial, Helvetica, sans-serif`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = ink
  const m = ctx.measureText?.(word)
  const ascent = m?.actualBoundingBoxAscent || LAYOUT_PX * 0.72 // a test's stub context measures nothing
  const descent = m?.actualBoundingBoxDescent || 0
  const at: number[] = []
  let x = 0
  for (let i = 0; i < word.length; i++) {
    at.push(x)
    const pair = i + 1 < word.length ? (ctx.measureText?.(word.slice(i, i + 2))?.width ?? 0) - (ctx.measureText?.(word[i + 1])?.width ?? 0) : (ctx.measureText?.(word[i])?.width ?? 0)
    x += (pair || LAYOUT_PX * 0.7) * (i + 1 < word.length ? spacing : 1)
  }
  const height = ascent + descent
  const width = x + shear * height
  const scale = Math.min((L * (L > 8 ? FIT.long : FIT.short)) / width, (H * FIT.height) / height)
  const w = width * scale
  const h = height * scale
  const box = { x: (L - w) / 2, y: H * FIT.centreY - h / 2, w, h }
  ctx.translate(box.x, box.y + ascent * scale)
  ctx.transform(scale, 0, -shear * scale, scale, shear * descent * scale, 0)
  for (let i = 0; i < word.length; i++) ctx.fillText(word[i], at[i], 0)
  ctx.restore()
  if (livery?.accent) {
    ctx.fillStyle = livery.accent
    ctx.fillRect(L * 0.2, H * 0.74, L * 0.6, H * 0.03)
  }
  return box
}
