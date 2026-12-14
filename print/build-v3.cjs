// v3 print drafts: v2's magazine direction with the real koast.studio logo file (no display font),
// Inter Tight lowercase everywhere else (image labels and the card tagline are uppercase on purpose),
// halftone photos, black / white / cream only. v1 and v2 are untouched; v3 files end in -v3.
// Run: cd print && npm i && python3 src/prep-v2.py && python3 src/prep-v3.py && node build-v3.cjs && python3 qc.py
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

// Inter Tight only (brand book), SIL OFL, static files so they embed as real fonts
const FONTS = [400, 600, 700, 800, 900]
  .map((w) => `@font-face{font-family:'Inter Tight';font-weight:${w};font-display:block;src:url(data:font/woff2;base64,${font(`@fontsource/inter-tight/files/inter-tight-latin-${w}-normal.woff2`)}) format('woff2')}`)
  .join('\n')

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
  .big { display: inline-block; font-weight: 900; line-height: .8; letter-spacing: -.055em; white-space: nowrap }
  .logo { display: block; width: 100%; height: auto }
  .micro { position: absolute; white-space: nowrap; overflow: hidden; font-weight: 700; letter-spacing: .16em }
  .qr svg { display: block; width: 100%; height: 100% }
  .grain { position: absolute; inset: 0; pointer-events: none; opacity: .22; mix-blend-mode: multiply;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='300' height='300'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.95' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1.5 -.4'/%3E%3C/filter%3E%3Crect width='300' height='300' filter='url(%23n)'/%3E%3C/svg%3E"); background-size: 1.4in }
</style></head><body>`

// fit [data-fit] text to an exact width in inches (huge edge-to-edge type)
// run in the page once fonts are ready: size each [data-fit] so its ink spans exactly that many inches
async function fit(page) {
  await page.evaluate(async () => {
    await document.fonts.ready
    for (const el of document.querySelectorAll('[data-fit]')) {
      const want = parseFloat(el.dataset.fit) * 96
      if (el.tagName === 'IMG') { el.style.width = want + 'px'; continue }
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
const LOGO = { cream: img('src/img/v3-logo-cream.png'), black: img('src/img/v3-logo-black.png') }
const logo = (color, w, style = '') => `<img class="abs logo" src="${LOGO[color]}" alt="koast.studio" style="width:${w}in;${style}">`
const wav = (n) => `WAV ${String(n).padStart(2, '0')}.`

/** Photo-booth strip: frames stacked down one edge, numbered like a contact sheet. */
function strip({ left, top, kind, keys, fw, fh, gap, label }) {
  return keys
    .map((k, i) => {
      const dark = k === 'b' || k === 'd' // black dots: these frames print on cream
      const y = top + i * (fh + gap)
      return `<div class="abs" style="left:${left}in;top:${y}in;width:${fw}in;height:${fh}in;background:${dark ? CREAM : BLACK};overflow:hidden">
        <img src="${img(`src/img/v2-strip-${kind}-${k}.png`)}" style="display:block;width:100%;height:100%"></div>
      <p class="abs" style="left:${left}in;top:${y + fh + 0.012}in;font-size:${label}pt;font-weight:700;letter-spacing:.2em;color:${CREAM}">${wav(i + 1)}</p>`
    })
    .join('')
}

const SMALL = (pt) => `font-size:${pt}pt;line-height:1.38;font-weight:600;letter-spacing:.01em`
const KICK = (pt) => `font-size:${pt}pt;font-weight:800;letter-spacing:.16em`
const RULE = (c) => `border-top:.5pt solid ${c};margin:.07in 0`

// ---------------- flyer A v3: big halftone portrait (@jxgior), logo across the top, editorial tiny column ----------------
function flyerA() {
  const W = 8.5 + 2 * BLEED, H = 11 + 2 * BLEED, s = BLEED + 0.42, q = 4.3, photoBottom = 6.25
  return base(W, H) + `
<div class="page" style="background:${BLACK};color:${CREAM}">
  <div class="abs" style="left:2.05in;top:0;width:${W - 2.05}in;height:${photoBottom}in;overflow:hidden;-webkit-mask-image:linear-gradient(to bottom,transparent 0,transparent 2.7in,#000 3.25in);mask-image:linear-gradient(to bottom,transparent 0,transparent 2.7in,#000 3.25in)">
    <img src="${img('src/img/v3-portrait-cream.png')}" style="position:absolute;left:0;top:2.2in;width:6.7in;height:6.6in">
  </div>
  <div class="grain" style="mix-blend-mode:screen;opacity:.12;z-index:2"></div>
  ${micro(W, H, BLEED + 0.2, MICRO, { color: CREAM, size: 5.5 })}

  ${logo('cream', 7.6, `left:.55in;top:.55in;z-index:3`)}

  <div class="abs" style="left:${s}in;top:3.58in;width:1.32in;z-index:3">
    <p style="${KICK(5.2)};letter-spacing:.1em">${ISSUE}</p>
    <div style="${RULE(CREAM)}"></div>
    <p style="${KICK(5.2)}">in this issue</p>
    <p style="${SMALL(6.4)};margin-top:.03in">01 &nbsp;instant leases<br>02 &nbsp;custom production<br>03 &nbsp;mixing<br>04 &nbsp;placements</p>
    <div style="${RULE(CREAM)}"></div>
    <p style="${KICK(5.2)}">produced for</p>
    <p style="${SMALL(6.4)};margin-top:.03in">roddy ricch / e-40<br>yg / pnb rock<br>k camp</p>
    <div style="${RULE(CREAM)}"></div>
    <p style="${KICK(5.2)}">on record</p>
    <p style="${SMALL(6.4)};margin-top:.03in">120m+ streams / riaa gold<br>netflix / hbo max / nba 2k</p>
  </div>

  <div class="abs" style="left:2.05in;top:${photoBottom}in;right:${s}in;${RULE(CREAM)};margin:0"></div>
  <p class="abs" style="right:${s}in;top:${photoBottom + 0.06}in;${KICK(5.2)}">${wav(1)} / koast, hollywood ca / photo @jxgior &nbsp; &nbsp; p. 01</p>

  <div class="abs qr" style="left:${s}in;top:${H - s - q - 0.1}in;width:${q}in;height:${q}in;background:${CREAM};z-index:5">${qrCream(LINKS.flyer)}</div>
  <div class="abs" style="left:${s + q + 0.3}in;right:${s}in;top:${H - s - q + 0.12}in;z-index:3">
    <p class="big" style="font-size:46pt;line-height:.86">scan<br>for<br>beats.</p>
    <p style="margin-top:.24in;font-size:13pt;font-weight:900;letter-spacing:-.01em">koast.studio/beats</p>
    <div style="${RULE(CREAM)};margin-top:.14in"></div>
    <p style="${SMALL(6.6)}">instant mp3, wav and unlimited leases. press play, pick a license, check out on beatstars.</p>
    <p style="margin-top:.16in;${KICK(5.6)};line-height:1.7">ig @koast<br>yt / tiktok @prodbykoast</p>
  </div>
</div></body></html>`
}

// ---------------- flyer B v3: photo band splitting logo / "beats", portrait strip down the left edge ----------------
function flyerB() {
  const W = 8.5 + 2 * BLEED, H = 11 + 2 * BLEED, s = BLEED + 0.42, q = 3.98
  const L = 1.72 // main column starts right of the strip
  const band = { top: 2.62, h: 2.3 }
  const span = W - L - s + 0.05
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

  <p class="abs" style="left:${L}in;top:${s - 0.02}in;${KICK(5.6)}">${folio(2)}</p>
  ${logo('black', span - 0.1, `left:${L}in;top:.72in;z-index:4`)}
  <p class="abs big" data-fit="${span}" style="left:${L - 0.06}in;top:${band.top + band.h - 0.62}in;${outline};z-index:4">beats</p>
  <p class="abs" style="right:${s}in;top:${band.top + 0.1}in;${KICK(5.2)};color:${CREAM};background:${BLACK};padding:.03in .06in;z-index:4">${wav(6)} / in the room, hollywood ca / photo @jxgior</p>

  <div class="abs" style="left:${L}in;top:${H - s - q}in;width:${W - L - s - q - 0.28}in;z-index:4">
    <p class="big" style="font-size:28pt;line-height:.9">scan.<br>play.<br>lease.</p>
    <p style="margin-top:.18in;font-size:11.5pt;font-weight:900;letter-spacing:-.01em">koast.studio/beats</p>
    <div style="${RULE(BLACK)};margin-top:.12in"></div>
    <p style="${KICK(5.2)}">produced for</p>
    <p style="${SMALL(6.6)}">roddy ricch / e-40 / yg<br>pnb rock / k camp</p>
    <div style="${RULE(BLACK)}"></div>
    <p style="${KICK(5.2)}">on record</p>
    <p style="${SMALL(6.6)}">120m+ streams / riaa gold</p>
    <div style="${RULE(BLACK)}"></div>
    <p style="${KICK(5.2)};line-height:1.7">ig @koast<br>yt / tiktok @prodbykoast</p>
  </div>
  <div class="abs qr" style="right:${s - 0.18}in;top:${H - s - q - 0.06}in;width:${q + 0.3}in;height:${q + 0.3}in;z-index:5">${qrWide(LINKS.flyer)}</div>
</div></body></html>`
}

// ---------------- business card v3: front = v2 front with the logo file in cream; back = minimal, logo + contact + QR ----------------
function card() {
  const W = 3.5 + 2 * BLEED, H = 2 + 2 * BLEED, q = 1.92
  const lw = 2.3 // logo width on the front
  return base(W, H) + `
<div class="page" style="background:${BLACK};color:${CREAM}">
  ${strip({ left: BLEED + 0.12, top: BLEED + 0.1, kind: 'card', keys: ['c', 'a', 'e'], fw: 0.86, fh: 0.5, gap: 0.12, label: 3.6 })}
  <div class="grain" style="mix-blend-mode:screen;opacity:.1"></div>
  <p class="abs" style="left:1.2in;top:${BLEED + 0.12}in;${KICK(4.4)}">KOAST MADE THE WAVE</p>
  ${logo('cream', lw, `left:1.2in;top:${H / 2 - (lw * 1028) / 3900 / 2}in`)}
  <p class="abs" style="left:1.2in;bottom:${BLEED + 0.13}in;${KICK(4.4)};line-height:1.7">music producer / songwriter / engineer<br>www.koast.studio</p>
</div>
<div class="page" style="background:${CREAM};color:${BLACK}">
  <!-- 6-module quiet zone; modules land where a 1.92in standard code would -->
  <div class="abs qr" style="left:${BLEED + 0.03 - (2 * q) / 41}in;top:${(H - q) / 2 - (2 * q) / 41}in;width:${(q * 45) / 41}in;height:${(q * 45) / 41}in">${qrWide(LINKS.card)}</div>
  ${logo('black', 1.16, `left:2.2in;top:${BLEED + 0.42}in`)}
  <div class="abs" style="left:2.2in;bottom:${BLEED + 0.42}in;width:1.1in">
    <p style="${SMALL(5.4)};font-weight:700">www.koast.studio</p>
    <p style="${SMALL(5.4)};margin-top:.05in">ig @koast<br>yt / tiktok @prodbykoast</p>
    <p style="${KICK(3.8)};margin-top:.08in">scan for beats</p>
  </div>
</div></body></html>`
}

const JOBS = [
  { name: 'flyer-a-letter-v3', make: flyerA, w: 8.75, h: 11.25 },
  { name: 'flyer-b-letter-v3', make: flyerB, w: 8.75, h: 11.25 },
  { name: 'business-card-v3', make: card, w: 3.75, h: 2.25, labels: ['front', 'back'] },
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
    for (const f of ["800 40px 'Inter Tight'"]) if (!(await pdfPage.evaluate((f) => document.fonts.check(f), f))) throw new Error(`font missing: ${f}`)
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
