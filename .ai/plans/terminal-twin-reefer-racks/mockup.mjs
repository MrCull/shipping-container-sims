// Draws the reefer rack mockup to scale (metres) from the layout numbers in the issue: `node mockup.mjs` in this folder writes mock.html.
import { readFileSync, writeFileSync } from 'node:fs'
const BAY = 6.7, ROW = 2.9, RACK = 3.35, L40 = 12.19, W = 2.44, H = 2.9
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
const PLAIN = ['#8c4a3f', '#4a6484', '#a9674f', '#5f7f8a', '#7a5870', '#55708f', '#9a7b52']
const rect = (x, y, w, h, f, extra = '') => `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" fill="${f}" ${extra}/>`
const text = (x, y, s, size, o = '') => `<text x="${x}" y="${y}" font-size="${size}" ${o}>${s}</text>`
/** A block seen from above, truck end at x = 0, quay to the right. */
function block(y, racks, rowsMode, fill = 0.93) {
  let s = ''
  const bays = racks === 3 ? 44 : 45, len = 45 * BAY + RACK
  let x = 0, k = 0; const pairs = racks * 2
  while (x < len - 1) {
    const reefer = k < pairs
    for (let r = 0; r < 8; r++) {
      const yy = y + r * ROW + 0.23
      const plug = rowsMode ? r < 2 : reefer
      if (rnd() < fill) s += rect(x + 0.6, yy, L40, W, plug ? '#f4f7f8' : PLAIN[Math.floor(rnd() * PLAIN.length)], plug ? 'stroke="#5b7f93" stroke-width=".35"' : '')
    }
    x += 2 * BAY; k++
    if (!rowsMode && reefer && k % 2 === 1) { s += rect(x - 0.6 + 0.45, y - 0.4, RACK + 0.3, 8 * ROW + 0.8, '#1b6fa8'); x += RACK }
    if (len - x < 2 * BAY) { if (len - x >= BAY - .1) for (let r = 0; r < 8; r++) s += rect(x + .3, y + r * ROW + .23, 6.06, W, rowsMode && r < 2 ? '#f4f7f8' : PLAIN[Math.floor(rnd() * PLAIN.length)], rowsMode && r < 2 ? 'stroke="#5b7f93" stroke-width=".35"' : ''); break }
  }
  return s
}
function yard(rowsMode, title, sub) {
  let s = ''
  for (let b = 0; b < 16; b++) {
    const y = b * 31
    s += text(-7, y + 16, 'B' + String(b + 1).padStart(2, '0'), 9, 'text-anchor="end" fill="#44545e"')
    s += rect(-1.5, y - 1.5, 45 * BAY + RACK + 3, 8 * ROW + 3, '#c3c5c0')
    s += block(y, b >= 6 && b <= 9 ? 3 : 1, rowsMode)
  }
  return `<figure><h2>${title}</h2><p>${sub}</p><svg viewBox="-36 -8 348 512">${s}</svg><div class="ends"><span>Truck end</span><span>Quay end</span></div></figure>`
}
function section() {
  let s = ''; const x0 = 8, g = 40
  s += rect(0, g, 66, 1.2, '#aab0ae')
  for (const [bx, mach] of [[x0, 1], [x0 + 2 * BAY + RACK, 0]])
    for (let t = 0; t < 4; t++) {
      const y = g - (t + 1) * H
      s += rect(bx + .6, y + .05, L40, H - .1, '#f4f7f8', 'stroke="#5b7f93" stroke-width=".18"')
      const mx = mach ? bx + .6 + L40 - 1.1 : bx + .6
      s += rect(mx, y + .35, 1.1, H - .7, '#7f97a3') + rect(mx + .25, y + .7, .6, .6, '#33464f')
    }
  // the rack: 4 decks between the two bays
  const rx = x0 + 2 * BAY - .6 + .9, rw = RACK + 1.2 - 1.8
  for (const p of [rx, rx + rw - .25]) s += rect(p, g - 4 * H + .4, .25, 4 * H - .4, '#1b6fa8')
  for (let t = 0; t < 4; t++) { const y = g - t * H; if (t) s += rect(rx - .3, y - .1, rw + .6, .2, '#1b6fa8'); s += rect(rx, y - 1.15, rw, .1, '#1b6fa8'); s += rect(rx + rw / 2 - .35, y - 1.9, .7, .9, '#f0b429') }
  // plain stack next door, 5 high
  const px = x0 + 4 * BAY + RACK
  for (let t = 0; t < 5; t++) s += rect(px + .6, g - (t + 1) * H + .05, L40, H - .1, PLAIN[t], '')
  const dim = (a, b, y, l) => `<path d="M${a} ${y}H${b}M${a} ${y - .6}v1.2M${b} ${y - .6}v1.2" stroke="#26343c" stroke-width=".15" fill="none"/>` + text((a + b) / 2, y + 2.1, l, 1.5, 'text-anchor="middle" fill="#26343c"')
  s += dim(x0 + .6, x0 + .6 + L40, 43, '40 ft reefer') + dim(x0 + .6 + L40, x0 + 2 * BAY + RACK + .6, 43, '4.6 m') + dim(x0 + 2 * BAY + RACK + .6, x0 + 2 * BAY + RACK + .6 + L40, 43, '40 ft reefer') + dim(px + .6, px + .6 + L40, 43, 'other boxes, 5 high')
  s += text(rx + rw / 2, g - 4 * H - 3.2, 'Rack with plugs,', 1.5, 'text-anchor="middle" fill="#0f527f" font-weight="600"') + text(rx + rw / 2, g - 4 * H - 1.3, '4 decks', 1.5, 'text-anchor="middle" fill="#0f527f" font-weight="600"')
  s += text(2, g - 8, 'Truck', 1.5, 'fill="#44545e"') + text(2, g - 6.2, 'end', 1.5, 'fill="#44545e"')
  return `<svg viewBox="0 20 58 27">${s}</svg>`
}
const photo = readFileSync('photo-racks.jpg').toString('base64')
writeFileSync('mock.html', `<!doctype html><meta charset="utf-8"><style>
body{margin:0;width:1500px;background:#eceeea;font-family:Inter,"Helvetica Neue",Arial,sans-serif;color:#1d2a31;padding:36px 40px;box-sizing:border-box}
h1{font-size:30px;margin:0 0 4px}h2{font-size:20px;margin:0}p{margin:2px 0 10px;font-size:15px;color:#44545e}
.top{display:grid;grid-template-columns:1fr 1fr;gap:28px}.bot{display:grid;grid-template-columns:1.75fr 1fr;gap:28px;margin-top:28px}
figure{margin:0;background:#fff;padding:18px;border-radius:6px}svg{display:block;width:100%}img{width:100%;height:330px;object-fit:cover;display:block}
.ends{display:flex;justify-content:space-between;font-size:14px;color:#44545e;margin-top:6px;padding-left:72px}
.key{display:flex;gap:26px;font-size:15px;margin:10px 0 20px}.key i{display:inline-block;width:26px;height:13px;margin-right:8px;vertical-align:-1px}</style>
<h1>Reefer places at the truck end, in racks</h1><p>Drawn to scale, from above. A mockup, not a game picture. Both plans use the block spacing from the photo.</p>
<div class="key"><span><i style="background:#f4f7f8;border:1px solid #5b7f93"></i>Place with a reefer plug</span><span><i style="background:#1b6fa8"></i>Rack</span><span><i style="background:#8c4a3f"></i>Any other box</span></div>
<div class="top">${yard(true, 'Now', 'Two rows along every block, no racks: 2,816 forty-foot places')}${yard(false, 'Proposed', '24 racks, three each in B07 to B10: 1,536 places (TTI: 1,518 plugs)')}</div>
<div class="bot"><figure><h2>One rack from the side</h2><p>Reefers stand with their cooling units against the rack, 4 high</p>${section()}</figure><figure><h2>TTI from the air</h2><p>White reefers at the truck end, grey racks between them</p><img src="data:image/jpeg;base64,${photo}"></figure></div>`)
