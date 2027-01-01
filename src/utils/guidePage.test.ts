import { describe, expect, it } from 'vitest'
import { guideDocument, renderGuideBody } from './guidePage'

const sim = { id: 'yardshift', title: 'Yardshift', tagline: 'Dig <out> the box', description: 'A puzzle.', tags: [] }
const MARKDOWN = `# The guide

Press \`B\`, then **go** to [the yard](#the-yard).

## The yard

- a < b

| Key | What |
|---|---|
| \`B\` | Back |`

describe('guide page', () => {
  it('holds the whole text as HTML, with the contents, the anchors and a way to the game', () => {
    const html = renderGuideBody(sim, MARKDOWN, '/a.jpg', [{ ...sim, id: 'other', title: 'Other' }])
    expect(html).toContain('<h1 id="the-guide">The guide</h1><img src="/a.jpg" alt="Yardshift: Dig &lt;out&gt; the box">')
    expect(html).toContain('<p>Press <code>B</code>, then <strong>go</strong> to <a href="#the-yard">the yard</a>.</p>')
    expect(html).toContain('<li><a href="#the-yard">The yard</a></li>')
    expect(html).toContain('<li>a &lt; b</li>')
    expect(html).toContain('<tr><th scope="col">Key</th><th scope="col">What</th></tr>')
    expect(html).toContain('<a class="play" href="/sim/yardshift">')
    expect(html).toContain('<a href="/sim/other">Other</a>')
  })

  it('keeps the head of index.html but not the app, and counts its own visits', () => {
    const index = `<html><head><script>gtag('config', 'G', { send_page_view: false });</script><title>T</title>
      <script type="module" crossorigin src="/a.js"></script><link rel="modulepreload" href="/b.js"><link rel="stylesheet" href="/c.css">
      <link rel="canonical" href="/x"></head><body><div id="app"></div></body></html>`
    const html = guideDocument(index, 'p{}', '<main>text</main>')
    expect(html).toContain('<title>T</title>')
    expect(html).toContain('rel="canonical"')
    expect(html).toContain('send_page_view: true')
    expect(html).toContain('<style>p{}</style>')
    expect(html).toContain('<main>text</main>')
    expect(html).not.toMatch(/\.js|\.css|id="app"/)
  })

  it('builds without a Google tag, and refuses one whose page view it cannot switch on', () => {
    const page = (head: string) => guideDocument(`<html><head>${head}</head><body></body></html>`, '', 'text')
    expect(page('')).toContain('<body>\ntext\n</body>')
    expect(() => page("<script>gtag('config', 'G')</script>")).toThrow('send_page_view')
  })
})
