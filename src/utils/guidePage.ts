/**
 * A game's guide as a web page of its own (`/sim/<id>/guide`): plain HTML with the whole text in it, so search engines and
 * link previews read it without running JavaScript. Pure: `vite-plugins/seoPages.ts` writes the file, from the same
 * Markdown that the game shows.
 */
import { parseGuide, type GuideSpan } from './guideText.ts'
import { SITE_NAME, absoluteUrl, escapeHtml, guidePath, simPath, type SeoGuide, type SeoSim } from './seo.ts'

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

const cells = (tag: 'th scope="col"' | 'td', row: readonly GuideSpan[][]): string =>
  `<tr>${row.map((c) => `<${tag}>${spansHtml(c)}</${tag.slice(0, 2)}>`).join('')}</tr>`

/** The body of the page: the way back to the game, the contents, and the text with the anchors GitHub gives its headings. */
export function renderGuideBody(sim: SeoSim, markdown: string, image: string, others: readonly SeoSim[]): string {
  const blocks = parseGuide(markdown)
  const contents = blocks.flatMap((b) => (b.kind === 'heading' && b.level === 2 ? [`<li><a href="#${b.id}">${escapeHtml(b.text)}</a></li>`] : []))
  const cover = `<img src="${escapeHtml(image)}" alt="${escapeHtml(`${sim.title}: ${sim.tagline}`)}">`
  const text = blocks.map((b) => {
    if (b.kind === 'heading') return `<h${b.level} id="${b.id}">${escapeHtml(b.text)}</h${b.level}>${b.level === 1 ? cover : ''}`
    if (b.kind === 'paragraph') return `<p>${spansHtml(b.spans)}</p>`
    if (b.kind === 'table') return `<div class="table"><table><thead>${cells('th scope="col"', b.head)}</thead><tbody>${b.rows.map((r) => cells('td', r)).join('')}</tbody></table></div>`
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
  const html = indexHtml
    .replace(/\s*<script\b[^>]*type="module"[^>]*>[\s\S]*?<\/script>/g, '')
    .replace(/\s*<link\b[^>]*rel="(?:stylesheet|modulepreload)"[^>]*>/g, '')
    .replace('send_page_view: false', 'send_page_view: true')
    .replace('</head>', () => `  <style>${css}</style>\n  </head>`)
  const out = html.replace(/<body>[\s\S]*<\/body>/, () => `<body>\n${body}\n</body>`)
  if (out === html) throw new Error('guide page: index.html has no <body>')
  return out
}

/** schema.org data: the article, the game it is about, and the trail back to the home page. */
export function guideJsonLd(sim: SeoSim, guide: SeoGuide, imageUrl: string): object {
  const url = absoluteUrl(guidePath(sim.id))
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'TechArticle',
        headline: guide.title,
        description: guide.description,
        url,
        image: imageUrl,
        inLanguage: 'en',
        isAccessibleForFree: true,
        about: { '@type': 'VideoGame', name: sim.title, url: absoluteUrl(simPath(sim.id)) },
        publisher: { '@type': 'Organization', name: SITE_NAME, url: absoluteUrl('/') },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Games', item: absoluteUrl('/') },
          { '@type': 'ListItem', position: 2, name: sim.title, item: absoluteUrl(simPath(sim.id)) },
          { '@type': 'ListItem', position: 3, name: 'Guide', item: url },
        ],
      },
    ],
  }
}
