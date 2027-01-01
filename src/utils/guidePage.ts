/**
 * A game's guide as a web page of its own (`/sim/<id>/guide`): plain HTML with the whole text in it, so search engines and
 * link previews read it without running JavaScript. Pure: `vite-plugins/seoPages.ts` writes the file, from the same
 * Markdown that the game shows.
 */
import { parseGuide, type GuideSpan } from './guideText.ts'
import { SITE_NAME, escapeHtml, simPath, type SeoSim } from './seo.ts'

const spansHtml = (spans: readonly GuideSpan[]): string =>
  spans
    .map((s) => {
      const text = escapeHtml(s.text)
      if (s.kind === 'bold') return `<strong>${text}</strong>`
      if (s.kind === 'code') return `<code>${text}</code>`
      if (s.kind === 'link') return `<a href="${escapeHtml(s.href ?? '')}">${text}</a>`
      return text
    })
    .join('')

const headRow = (row: readonly GuideSpan[][]): string => `<tr>${row.map((c) => `<th scope="col">${spansHtml(c)}</th>`).join('')}</tr>`
const bodyRow = (row: readonly GuideSpan[][]): string => `<tr>${row.map((c) => `<td>${spansHtml(c)}</td>`).join('')}</tr>`

/** The body of the page: the way back to the game, the contents, and the text with the anchors GitHub gives its headings. */
export function renderGuideBody(sim: SeoSim, markdown: string, image: string, others: readonly SeoSim[]): string {
  const blocks = parseGuide(markdown)
  const contents = blocks.flatMap((b) => (b.kind === 'heading' && b.level === 2 ? [`<li><a href="#${b.id}">${escapeHtml(b.text)}</a></li>`] : []))
  const cover = `<img src="${escapeHtml(image)}" alt="${escapeHtml(`${sim.title}: ${sim.tagline}`)}">`
  const text = blocks.map((b) => {
    if (b.kind === 'heading') return `<h${b.level} id="${b.id}">${escapeHtml(b.text)}</h${b.level}>${b.level === 1 ? cover : ''}`
    if (b.kind === 'paragraph') return `<p>${spansHtml(b.spans)}</p>`
    if (b.kind === 'table') return `<div class="table"><table><thead>${headRow(b.head)}</thead><tbody>${b.rows.map(bodyRow).join('')}</tbody></table></div>`
    const tag = b.ordered ? 'ol' : 'ul'
    return `<${tag}>${b.items.map((i) => `<li>${spansHtml(i)}</li>`).join('')}</${tag}>`
  })
  const play = `<a class="play" href="${simPath(sim.id)}">Open ${escapeHtml(sim.title)}</a>`
  return [
    `<header><nav aria-label="Breadcrumb"><a href="/">${escapeHtml(SITE_NAME)}</a> / <a href="${simPath(sim.id)}">${escapeHtml(sim.title)}</a> / Guide</nav>${play}</header>`,
    `<div class="columns"><nav class="contents" aria-label="Contents"><ul>${contents.join('')}</ul></nav>`,
    `<main>${text.join('\n')}</main></div>`,
    `<footer>${play}<p>More free container games: ${others.map((o) => `<a href="${simPath(o.id)}">${escapeHtml(o.title)}</a>`).join(', ')}.</p></footer>`,
  ].join('\n')
}

/**
 * The page from the built index.html: its head (icon, analytics, search tags) without the app's scripts and styles.
 * No router counts the visit here, so the Google tag sends it itself.
 */
export function guideDocument(indexHtml: string, css: string, body: string): string {
  // the smoke build has no Google tag; where there is one, its page view must be there to switch on
  const needed = ['</head>', '<body>', ...(indexHtml.includes("gtag('config'") ? ['send_page_view: false'] : [])]
  for (const part of needed) {
    if (!indexHtml.includes(part)) throw new Error(`guide page: index.html has no ${part}`)
  }
  return indexHtml
    .replace(/\s*<script\b[^>]*type="module"[^>]*>[\s\S]*?<\/script>/g, '')
    .replace(/\s*<link\b[^>]*rel="(?:stylesheet|modulepreload)"[^>]*>/g, '')
    .replace('send_page_view: false', 'send_page_view: true')
    .replace('</head>', () => `  <style>${css}</style>\n  </head>`)
    .replace(/<body>[\s\S]*<\/body>/, () => `<body>\n${body}\n</body>`)
}
