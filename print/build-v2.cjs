// v2 print drafts: magazine-cover direction. Bubbly cream display type over grainy black-and-white
// gear photos, microtype around the edges, huge edge-to-edge type, halftone texture, cover lines.
// Black / white / cream only. v1 (build.cjs) is untouched; v2 files end in -v2.
// Run: cd print && npm i && python3 src/prep-v2.py && node build-v2.cjs && python3 qc.py
const fs = require('fs')
const path = require('path')
const QRCode = require('qrcode')
const { chromium } = require('playwright')

const OUT = path.join(__dirname, 'out')
fs.mkdirSync(path.join(OUT, 'preview'), { recursive: true })
const img = (f) => 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, f)).toString('base64')
const font = (f) => fs.readFileSync(require.resolve(f)).toString('base64')

// QR targets, same as v1 (GA4 counts flyer vs card scans)
const LINKS = {
  flyer: 'https://koast.studio/beats?utm_source=flyer&utm_medium=print',
  card: 'https://koast.studio/beats?utm_source=card&utm_medium=print',
}
const QR = {}
const qrCream = (url) => QR[url].replace(/fill="#ffffff"/g, `fill="${CREAM}"`)
const QR_WIDE = {} // 6-module quiet zone, for a code that sits near the page edge
const qrWide = (url) => QR_WIDE[url].replace(/fill="#ffffff"/g, `fill="${CREAM}"`)

const BLACK = '#000000'
const CREAM = '#efe7d6' // the site's bone
const WHITE = '#ffffff'
const BLEED = 0.125

// Inter Tight (text) + Bagel Fat One (bubbly display), both SIL OFL, static files so they embed as real fonts
const FONTS =
  [400, 600, 700, 800, 900]
    .map((w) => `@font-face{font-family:'Inter Tight';font-weight:${w};font-display:block;src:url(data:font/woff2;base64,${font(`@fontsource/inter-tight/files/inter-tight-latin-${w}-normal.woff2`)}) format('woff2')}`)
    .join('\n') +
  `\n@font-face{font-family:'Bubble';font-weight:400;font-display:block;src:url(data:font/woff2;base64,${font('@fontsource/bagel-fat-one/files/bagel-fat-one-latin-400-normal.woff2')}) format('woff2')}`

const base = (w, h) => `
<!doctype html><html><head><meta charset="utf-8">
<style>
${FONTS}
  @page { size: ${w}in ${h}in; margin: 0 }
  * { box-sizing: border-box; margin: 0; padding: 0 }
  html, body { width: ${w}in; -webkit-print-color-adjust: exact; print-color-adjust: exact }
  body { font-family: 'Inter Tight', sans-serif; }
  .page { position: relative; width: ${w}in; height: ${h}in; overflow: hidden; break-after: page }
  .abs { position: absolute }
  .bub { display: inline-block; font-family: 'Bubble'; font-weight: 400; line-height: .82; letter-spacing: -.02em; white-space: nowrap }
  .up { text-transform: uppercase }
  .micro { position: absolute; white-space: nowrap; overflow: hidden; font-weight: 700; text-transform: uppercase; letter-spacing: .22em }
  .qr svg { display: block; width: 100%; height: 100% }
  .grain { position: absolute; inset: 0; pointer-events: none; opacity: .22; mix-blend-mode: multiply;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='300' height='300'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.95' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1.5 -.4'/%3E%3C/filter%3E%3Crect width='300' height='300' filter='url(%23n)'/%3E%3C/svg%3E"); background-size: 1.4in }
</style></head><body>`

// fit [data-fit] text to an exact width in inches (huge edge-to-edge type)
const FIT = ''
// run in the page once fonts are ready: size each [data-fit] so its ink spans exactly that many inches
async function fit(page) {
  await page.evaluate(async () => {
    await document.fonts.ready
    for (const el of document.querySelectorAll('[data-fit]')) {
      const want = parseFloat(el.dataset.fit) * 96
      el.style.fontSize = '100px'
      el.style.fontSize = (100 * want) / el.getBoundingClientRect().width + 'px'
    }
  })
}

/** Microtype running around all four edges, `inset` in from the page edge (keep it inside the safe area). */
function micro(W, H, inset, text, { color, size = 6, blend, edges = 'tblr' } = {}) {
  const run = (text + '   ·   ').repeat(30)
  const st = `color:${color};font-size:${size}pt;${blend ? `mix-blend-mode:${blend};` : ''}`
  const len = (L) => `${L - 2 * inset - 0.3}in`
  return [
    edges.includes('t') && `<p class="micro" style="${st}left:${inset + 0.15}in;top:${inset}in;width:${len(W)}">${run}</p>`,
    edges.includes('b') && `<p class="micro" style="${st}left:${inset + 0.15}in;bottom:${inset}in;width:${len(W)}">${run}</p>`,
    edges.includes('r') && `<p class="micro" style="${st}right:${inset}in;top:${inset + 0.15}in;height:${len(H)};writing-mode:vertical-rl">${run}</p>`,
    edges.includes('l') && `<p class="micro" style="${st}left:${inset}in;top:${inset + 0.15}in;height:${len(H)};writing-mode:vertical-rl;transform:rotate(180deg)">${run}</p>`,
  ].filter(Boolean).join('\n  ')
}

const MICRO = 'koast.studio / beats / produced by koast / hollywood, ca / scan for beats / mp3 / wav / unlimited leases'
const ISSUE = 'vol. 01 / the beats issue'
const folio = (n) => `${ISSUE} / p. 0${n}`

/** Warped headline: one line, each letter stretched taller than the last (silhouette bends, words stay readable). */
const warp = (text, scales) =>
  [...text].map((c, i) => `<span style="display:inline-block;transform:scaleY(${scales[i] ?? scales[scales.length - 1]});transform-origin:50% 100%">${c}</span>`).join('')

/** Torn-paper edge as a clip-path: jagged on all four sides, seeded so it's the same every build. */
function torn(seed, amp = 1.6, steps = 26) {
  let x = seed * 9301 + 49297
  const r = () => ((x = (x * 9301 + 49297) % 233280) / 233280)
  const pts = []
  for (let i = 0; i <= steps; i++) pts.push([(i / steps) * 100, r() * amp])
  for (let i = 0; i <= steps; i++) pts.push([100 - r() * amp, (i / steps) * 100])
  for (let i = steps; i >= 0; i--) pts.push([(i / steps) * 100, 100 - r() * amp])
  for (let i = steps; i >= 0; i--) pts.push([r() * amp, (i / steps) * 100])
  return `polygon(${pts.map(([a, b]) => `${a.toFixed(2)}% ${b.toFixed(2)}%`).join(',')})`
}
const tape = (l, t, w, rot) =>
  `<div class="abs" style="left:${l}in;top:${t}in;width:${w}in;height:${w * 0.28}in;transform:rotate(${rot}deg);background:rgba(239,231,214,.78);box-shadow:0 .01in .03in rgba(0,0,0,.35);z-index:4"></div>`

/** Photo-booth strip: frames stacked down one edge, numbered like a contact sheet. */
function strip({ left, top, kind, keys, fw, fh, gap, label }) {
  return keys
    .map((k, i) => {
      const dark = k === 'b' || k === 'd' // black dots: these frames print on cream
      const y = top + i * (fh + gap)
      return `<div class="abs" style="left:${left}in;top:${y}in;width:${fw}in;height:${fh}in;background:${dark ? CREAM : BLACK};overflow:hidden">
        <img src="${img(`src/img/v2-strip-${kind}-${k}.png`)}" style="display:block;width:100%;height:100%"></div>
      <p class="abs up" style="left:${left}in;top:${y + fh + 0.012}in;font-size:${label}pt;font-weight:700;letter-spacing:.2em;color:${CREAM}">${String(i + 1).padStart(2, '0')}${'abcde'[i]}</p>`
    })
    .join('')
}

const SMALL = (pt) => `font-size:${pt}pt;line-height:1.38;font-weight:600;letter-spacing:.01em`
const KICK = (pt) => `font-size:${pt}pt;font-weight:800;letter-spacing:.2em;text-transform:uppercase`
const RULE = (c) => `border-top:.5pt solid ${c};margin:.07in 0`

// ---------------- flyer A v2: halftone face + warped headline, editorial tiny columns ----------------
function flyerA() {
  const W = 8.5 + 2 * BLEED, H = 11 + 2 * BLEED, s = BLEED + 0.42, q = 4.3, faceBottom = 6.25
  return base(W, H) + `
<div class="page" style="background:${BLACK};color:${CREAM}">
  <div class="abs" style="left:2.05in;top:0;width:${W - 2.05}in;height:${faceBottom}in;overflow:hidden">
    <img src="${img('src/img/v2-face-cream.png')}" style="position:absolute;left:-.1in;top:-.55in;width:7.4in;height:7.6in">
  </div>
  <div class="grain" style="mix-blend-mode:screen;opacity:.12;z-index:2"></div>
  ${micro(W, H, BLEED + 0.2, MICRO, { color: CREAM, size: 5.5 })}

  <p class="abs bub" data-fit="7.75" style="left:.42in;top:.55in;color:${CREAM};line-height:1;z-index:3">${warp('koast', [0.62, 0.78, 0.95, 1.14, 1.36])}</p>

  <div class="abs" style="left:${s}in;top:3.58in;width:1.32in;z-index:3">
    <p style="${KICK(5.2)};letter-spacing:.12em">${ISSUE}</p>
    <div style="${RULE(CREAM)}"></div>
    <p style="${KICK(5.2)}">in this issue</p>
    <p style="${SMALL(6.4)};margin-top:.03in">01 &nbsp;instant leases<br>02 &nbsp;custom production<br>03 &nbsp;mixing<br>04 &nbsp;placements</p>
    <div style="${RULE(CREAM)}"></div>
    <p style="${KICK(5.2)}">produced for</p>
    <p style="${SMALL(6.4)};margin-top:.03in">Roddy Ricch / E-40<br>YG / PNB Rock<br>K Camp</p>
    <div style="${RULE(CREAM)}"></div>
    <p style="${KICK(5.2)}">on record</p>
    <p style="${SMALL(6.4)};margin-top:.03in">120M+ streams / RIAA gold<br>Netflix / HBO Max / NBA 2K</p>
  </div>

  <div class="abs" style="left:2.05in;top:${faceBottom}in;right:${s}in;${RULE(CREAM)};margin:0"></div>
  <p class="abs up" style="right:${s}in;top:${faceBottom + 0.06}in;${KICK(5.2)}">fig. 01 / koast, hollywood ca &nbsp; &nbsp; p. 01</p>

  <div class="abs qr" style="left:${s}in;top:${H - s - q - 0.1}in;width:${q}in;height:${q}in;background:${CREAM};z-index:5">${qrCream(LINKS.flyer)}</div>
  <div class="abs" style="left:${s + q + 0.3}in;right:${s}in;top:${H - s - q + 0.12}in;z-index:3">
    <p class="bub" style="font-size:50pt;line-height:.86">scan<br>for<br>beats.</p>
    <p style="margin-top:.24in;font-size:13pt;font-weight:900;letter-spacing:-.01em">koast.studio/beats</p>
    <div style="${RULE(CREAM)};margin-top:.14in"></div>
    <p style="${SMALL(6.6)}">Instant MP3, WAV and unlimited leases. Press play, pick a license, check out on BeatStars.</p>
    <p class="up" style="margin-top:.16in;${KICK(5.6)};line-height:1.7">ig @koast<br>yt / tiktok @prodbykoast</p>
  </div>
</div>${FIT}</body></html>`
}

// ---------------- flyer B v2: photo band splitting the headline, portrait strip down the left edge ----------------
function flyerB() {
  const W = 8.5 + 2 * BLEED, H = 11 + 2 * BLEED, s = BLEED + 0.42, q = 3.98
  const L = 1.72 // main column starts right of the strip
  const band = { top: 2.42, h: 2.5 }
  const outline = `color:${BLACK};-webkit-text-stroke:.045in ${CREAM};paint-order:stroke fill`
  return base(W, H) + `
<div class="page" style="background:${CREAM};color:${BLACK}">
  <div class="abs" style="left:0;top:0;width:1.5in;height:${H}in;background:${BLACK}"></div>
  ${strip({ left: BLEED + 0.13, top: 0.5, kind: 'flyer', keys: ['a', 'b', 'c', 'd', 'e'], fw: 1.12, fh: 1.4, gap: 0.2, label: 4.8 })}
  <div class="abs" style="left:0;top:${band.top}in;width:${W}in;height:${band.h}in;background:${BLACK};overflow:hidden;z-index:2">
    <img src="${img('src/img/v2-band-cream.png')}" style="display:block;width:100%;height:100%;object-fit:cover">
  </div>
  <div class="grain" style="z-index:3"></div>
  ${micro(W, H, BLEED + 0.2, MICRO, { color: CREAM, size: 5.5, blend: 'difference', edges: 'tbr' })}

  <p class="abs up" style="left:${L}in;top:${s - 0.02}in;${KICK(5.6)}">${folio(2)}</p>
  <p class="abs bub" data-fit="${W - L - s + 0.05}" style="left:${L - 0.04}in;top:.52in;${outline};z-index:4">koast</p>
  <p class="abs bub" data-fit="${W - L - s + 0.05}" style="left:${L - 0.04}in;top:${band.top + band.h - 0.42}in;${outline};z-index:4">beats</p>
  <p class="abs up" style="right:${s}in;top:${band.top + 0.1}in;${KICK(5.2)};letter-spacing:.22em;color:${CREAM};background:${BLACK};padding:.03in .06in;z-index:4">fig. 02 / in the room, hollywood ca / photo @jxgior</p>

  <div class="abs" style="left:${L}in;top:${H - s - q}in;width:${W - L - s - q - 0.28}in;z-index:4">
    <p class="bub" style="font-size:30pt;line-height:.88">scan.<br>play.<br>lease.</p>
    <p style="margin-top:.18in;font-size:11.5pt;font-weight:900;letter-spacing:-.01em">koast.studio/beats</p>
    <div style="${RULE(BLACK)};margin-top:.12in"></div>
    <p style="${KICK(5.2)}">produced for</p>
    <p style="${SMALL(6.6)}">Roddy Ricch / E-40 / YG<br>PNB Rock / K Camp</p>
    <div style="${RULE(BLACK)}"></div>
    <p style="${KICK(5.2)}">on record</p>
    <p style="${SMALL(6.6)}">120M+ streams / RIAA gold</p>
    <div style="${RULE(BLACK)}"></div>
    <p class="up" style="${KICK(5.2)};line-height:1.7">ig @koast<br>yt / tiktok @prodbykoast</p>
  </div>
  <div class="abs qr" style="right:${s - 0.18}in;top:${H - s - q - 0.06}in;width:${q + 0.3}in;height:${q + 0.3}in;z-index:5">${qrWide(LINKS.flyer)}</div>
</div>${FIT}</body></html>`
}

// ---------------- business card v2: front = portrait strip + oversized name; back = torn scrap on black, flat QR ----------------
function card() {
  const W = 3.5 + 2 * BLEED, H = 2 + 2 * BLEED, q = 1.92
  return base(W, H) + `
<div class="page" style="background:${BLACK};color:${CREAM}">
  ${strip({ left: BLEED + 0.12, top: BLEED + 0.1, kind: 'card', keys: ['c', 'a', 'e'], fw: 0.86, fh: 0.5, gap: 0.12, label: 3.6 })}
  <div class="grain" style="mix-blend-mode:screen;opacity:.1"></div>
  <p class="abs up" style="left:1.2in;top:${BLEED + 0.12}in;${KICK(4.4)}">${folio(3)}</p>
  <p class="abs bub" data-fit="2.32" style="left:1.16in;top:.62in;color:${CREAM};line-height:1">${warp('koast', [0.8, 0.9, 1.0, 1.12, 1.26])}</p>
  <p class="abs up" style="left:1.2in;bottom:${BLEED + 0.13}in;${KICK(4.4)};line-height:1.7">producer / songwriter / engineer<br>koast.studio</p>
</div>
<div class="page" style="background:${BLACK};color:${BLACK}">
  <div class="grain" style="mix-blend-mode:screen;opacity:.14;z-index:1"></div>
  <div class="abs" style="left:2.12in;top:.27in;width:1.42in;height:1.72in;transform:rotate(-2.4deg);background:${CREAM};clip-path:${torn(7)};z-index:2;padding:.13in .12in .1in .13in">
    <p style="${KICK(3.9)}">vol. 01 / p. 04</p>
    <div style="position:relative;margin-top:.06in">
      <p class="bub" style="position:absolute;left:.012in;top:.01in;font-size:15pt;line-height:.84;opacity:.28">scan<br>for beats.</p>
      <p class="bub" style="position:relative;font-size:15pt;line-height:.84">scan<br>for beats.</p>
    </div>
    <div style="${RULE(BLACK)};margin:.06in 0"></div>
    <div style="display:flex;gap:.08in">
      <div style="flex:1"><p style="${KICK(3.6)}">contact</p><p style="${SMALL(4.7)};font-weight:700">koast.studio<br>ig @koast<br>yt / tiktok<br>@prodbykoast</p></div>
      <div style="flex:1"><p style="${KICK(3.6)}">services</p><p style="${SMALL(4.7)};font-weight:700">beats<br>production<br>mixing<br>placements</p></div>
    </div>
  </div>
  ${tape(2.55, 0.2, 0.55, -8)}
  <div class="grain" style="z-index:3;opacity:.16"></div>
  <div class="abs" style="left:0;top:0;width:${BLEED + 0.06 + q + 0.02}in;height:${H}in;background:${CREAM};z-index:5"></div>
  <div class="abs qr" style="left:${BLEED + 0.06}in;top:${(H - q) / 2}in;width:${q}in;height:${q}in;background:${CREAM};z-index:6">${qrCream(LINKS.card)}</div>
</div>${FIT}</body></html>`
}

const JOBS = [
  { name: 'flyer-a-letter-v2', make: flyerA, w: 8.75, h: 11.25 },
  { name: 'flyer-b-letter-v2', make: flyerB, w: 8.75, h: 11.25 },
  { name: 'business-card-v2', make: card, w: 3.75, h: 2.25, labels: ['front', 'back'] },
]

;(async () => {
  for (const url of Object.values(LINKS)) {
    QR[url] = await QRCode.toString(url, { type: 'svg', errorCorrectionLevel: 'M', margin: 4, color: { dark: '#000000', light: '#ffffff' } })
    QR_WIDE[url] = await QRCode.toString(url, { type: 'svg', errorCorrectionLevel: 'M', margin: 6, color: { dark: '#000000', light: '#ffffff' } })
  }
  const browser = await chromium.launch()
  for (const j of JOBS) {
    const html = j.make()
    const pdfPage = await browser.newPage()
    await pdfPage.setContent(html, { waitUntil: 'networkidle' })
    await fit(pdfPage)
    for (const f of ["800 40px 'Inter Tight'", "40px 'Bubble'"]) if (!(await pdfPage.evaluate((f) => document.fonts.check(f), f))) throw new Error(`font missing: ${f}`)
    await pdfPage.pdf({ path: path.join(OUT, `${j.name}.pdf`), width: `${j.w}in`, height: `${j.h}in`, printBackground: true, preferCSSPageSize: true })
    await pdfPage.close()
    // 300 dpi PNGs (bleed included) and trimmed previews
    for (const [dsf, dir, trim] of [[300 / 96, '', false], [j.w > 5 ? 1.4 : 3, 'preview', true]]) {
      const p = await browser.newPage({ viewport: { width: Math.round(j.w * 96), height: Math.round(j.h * 96) }, deviceScaleFactor: dsf })
      await p.setContent(html, { waitUntil: 'networkidle' })
      await fit(p)
      const pages = await p.$$('.page')
      for (let i = 0; i < pages.length; i++) {
        const suffix = j.labels ? `-${j.labels[i]}` : ''
        const box = await pages[i].boundingBox()
        const b = trim ? BLEED * 96 : 0
        const file = trim ? path.join(OUT, 'preview', `${j.name}${suffix}.png`) : path.join(OUT, `${j.name}${suffix}-300dpi.png`)
        await p.screenshot({ fullPage: true, path: file, clip: { x: box.x + b, y: box.y + b, width: box.width - 2 * b, height: box.height - 2 * b } })
      }
      await p.close()
    }
  }
  await browser.close()
  console.log('built', JOBS.map((j) => j.name).join(', '))
})()
