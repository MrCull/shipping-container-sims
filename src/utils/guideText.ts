/**
 * Reads a game's guide (Terminal Twin's `docs/user-guide.md`) into plain data. One file serves the repository, the game
 * (`GuideDialog.vue`) and the guide's own web page (`guidePage.ts`), so it knows only the Markdown the guide uses: headings, paragraphs, flat lists, tables, bold,
 * code and links. Anything else throws (the sim's `tests/user-guide.test.ts` reads the whole guide). Pure TS, no HTML strings.
 */
export interface GuideSpan {
  kind: 'text' | 'bold' | 'code' | 'link'
  text: string
  /** Of a link: `#<heading id>` in the guide, or an https address. */
  href?: string
}

export type GuideBlock =
  | { kind: 'heading'; level: 1 | 2 | 3; id: string; text: string }
  | { kind: 'paragraph'; spans: GuideSpan[] }
  | { kind: 'list'; ordered: boolean; items: GuideSpan[][] }
  | { kind: 'table'; head: GuideSpan[][]; rows: GuideSpan[][][] }

/** A heading's anchor, as GitHub makes it, so a link works in both places. */
export const headingId = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N} -]/gu, '').replace(/ /g, '-')

const INLINE = /\*\*(.+?)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)]+)\)/g

/** Markdown left over in plain text or inside bold would show as raw signs. */
const plain = (text: string): string => {
  if (/[*`]|\]\(/.test(text)) throw new Error(`guide: Markdown the app cannot draw: ${text}`)
  return text
}

export function spansOf(line: string): GuideSpan[] {
  const out: GuideSpan[] = []
  let at = 0
  for (const m of line.matchAll(INLINE)) {
    if (m.index > at) out.push({ kind: 'text', text: plain(line.slice(at, m.index)) })
    if (m[1] !== undefined) out.push({ kind: 'bold', text: plain(m[1]) })
    else if (m[2] !== undefined) out.push({ kind: 'code', text: m[2] })
    else {
      if (!/^(#|https:\/\/)/.test(m[4])) throw new Error(`guide: a link must go to a heading or an https address: ${m[4]}`)
      out.push({ kind: 'link', text: m[3], href: m[4] })
    }
    at = m.index + m[0].length
  }
  if (at < line.length) out.push({ kind: 'text', text: plain(line.slice(at)) })
  return out
}

const cellsOf = (line: string): GuideSpan[][] => line.replace(/^\|\s*|\s*\|$/g, '').split(/\s*\|\s*/).map(spansOf)

export function parseGuide(markdown: string): GuideBlock[] {
  return markdown
    .split(/\r?\n\s*\r?\n/)
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map((chunk): GuideBlock => {
      const lines = chunk.split(/\r?\n/)
      const heading = /^(#{1,3}) (.+)$/.exec(chunk)
      if (heading) return { kind: 'heading', level: heading[1].length as 1 | 2 | 3, id: headingId(heading[2]), text: heading[2] }
      if (lines.every((l) => l.startsWith('- '))) return { kind: 'list', ordered: false, items: lines.map((l) => spansOf(l.slice(2))) }
      if (lines.every((l) => /^\d+\. /.test(l))) return { kind: 'list', ordered: true, items: lines.map((l) => spansOf(l.replace(/^\d+\. /, ''))) }
      if (lines.every((l) => l.startsWith('|')) && /^\|[-| ]+\|$/.test(lines[1] ?? '')) return { kind: 'table', head: cellsOf(lines[0]), rows: lines.slice(2).map(cellsOf) }
      if (lines.length === 1 && !/^([#>|]|[-*] |```|!\[|<)/.test(chunk)) return { kind: 'paragraph', spans: spansOf(chunk) }
      throw new Error(`guide: Markdown the app cannot draw: ${lines[0]}`)
    })
}
