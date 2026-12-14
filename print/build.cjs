// Builds the print drafts: HTML layouts -> PDF (vector type + QR, bleed included) and 300 dpi PNG,
// plus trim-size preview PNGs. Run: cd print && npm i && python3 src/prep.py && node build.cjs
// Needs Playwright's Chromium (preinstalled in the dev container). Fonts come from node_modules.
const fs = require('fs')
const path = require('path')
const QRCode = require('qrcode')
const { chromium } = require('playwright')

const OUT = path.join(__dirname, 'out')
fs.mkdirSync(path.join(OUT, 'preview'), { recursive: true })
const img = (f) => 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, f)).toString('base64')

// QR targets. UTM tags let GA4 count scans by piece.
const LINKS = {
  flyer: 'https://koast.studio/beats?utm_source=flyer&utm_medium=print',
  card: 'https://koast.studio/beats?utm_source=card&utm_medium=print',
}
const QR = {}
const qr = (url) => QR[url]

// Inter Tight (SIL OFL), static weights from @fontsource: static files embed as real fonts in the PDF
// (the variable webfont comes out as Type 3, which some print preflights reject)
const FONTS = [400, 500, 600, 700, 800, 900]
  .map((w) => `@font-face{font-family:'Inter Tight';font-weight:${w};font-style:normal;font-display:block;src:url(data:font/woff2;base64,${fs.readFileSync(require.resolve(`@fontsource/inter-tight/files/inter-tight-latin-${w}-normal.woff2`)).toString('base64')}) format('woff2')}`)
  .join('\n')

const RED = '#e3120b'
const PAPER = '#f1ede4'
const BLEED = 0.125

const base = (w, h) => `
<!doctype html><html><head><meta charset="utf-8">
<style>
${FONTS}
  @page { size: ${w}in ${h}in; margin: 0 }
  * { box-sizing: border-box; margin: 0; padding: 0 }
  html, body { width: ${w}in; -webkit-print-color-adjust: exact; print-color-adjust: exact }
  body { font-family: 'Inter Tight', sans-serif; }
  .page { position: relative; width: ${w}in; height: ${h}in; overflow: hidden; page-break-after: always; break-after: page }
  .abs { position: absolute }
  .qr svg { display: block; width: 100%; height: 100% }
  .tape { position: absolute; background: rgba(241,237,228,.82); box-shadow: 0 0 0 .5px rgba(0,0,0,.08) }
  .grain { position: absolute; inset: 0; pointer-events: none; mix-blend-mode: multiply; opacity: .16;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='300' height='300'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1.4 -.35'/%3E%3C/filter%3E%3Crect width='300' height='300' filter='url(%23n)'/%3E%3C/svg%3E"); background-size: 1.6in }
  .up { text-transform: uppercase }
</style></head><body>`

// ---------------- flyer A: black, halftone studio photo, red tape, big QR ----------------
function flyerA() {
  const W = 8.5 + 2 * BLEED, H = 11 + 2 * BLEED, s = BLEED + 0.4 // safe edge
  return base(W, H) + `
<div class="page" style="background:#000;color:#fff">
  <img class="abs" src="${img('src/img/studio-halftone.png')}" style="left:0;top:0;width:${W}in;height:7in">
  <div class="abs" style="left:0;top:5.4in;width:${W}in;height:1.6in;background:linear-gradient(to bottom,rgba(0,0,0,0),#000)"></div>
  <div class="abs" style="left:0;top:0;width:${W}in;height:2.3in;background:linear-gradient(to bottom,rgba(0,0,0,.92) 35%,rgba(0,0,0,0))"></div>
  <img class="abs" src="${img('../public/assets/koast.studio-logo.png')}" style="left:${s}in;top:${s}in;width:2.3in">
  <p class="abs up" style="right:${s}in;top:${s + 0.05}in;font-size:9pt;font-weight:600;letter-spacing:.18em;text-align:right;line-height:1.5">from coast<br>to koast.</p>

  <p class="abs up" style="left:${BLEED + 0.22}in;top:5.05in;font-size:196pt;font-weight:900;letter-spacing:-.065em;line-height:.8;color:#fff">beats</p>
  <div class="abs up" style="left:${BLEED + 3.55}in;top:4.55in;transform:rotate(-5deg);background:${RED};color:#fff;padding:.07in .2in;font-size:17pt;font-weight:800;letter-spacing:.02em">instant leases</div>

  <div class="abs" style="left:${s}in;top:7.6in;width:2.95in;height:2.95in;background:#fff;padding:0">
    <div class="qr" style="width:100%;height:100%">${qr(LINKS.flyer)}</div>
  </div>
  <div class="abs" style="left:${s + 3.3}in;top:7.62in;right:${s}in">
    <p class="up" style="font-size:40pt;font-weight:900;letter-spacing:-.04em;line-height:.9">scan.<br>press play.<br><span style="color:${RED}">buy the beat.</span></p>
    <p style="margin-top:.2in;font-size:15pt;font-weight:700;letter-spacing:-.01em">koast.studio/beats</p>
    <div style="margin-top:.18in;border-top:1.5pt solid #fff;padding-top:.12in;font-size:9.5pt;line-height:1.45;font-weight:500">
      <p class="up" style="letter-spacing:.12em;font-weight:700;font-size:8pt;color:#bbb">produced for</p>
      <p style="font-size:12pt;font-weight:700">Roddy Ricch · E-40 · YG · PNB Rock · K Camp</p>
      <p class="up" style="margin-top:.08in;letter-spacing:.12em;font-weight:700;font-size:8pt;color:#bbb">120M+ streams · RIAA gold</p>
    </div>
  </div>
  <p class="abs up" style="left:${s}in;bottom:${s - 0.12}in;font-size:7.5pt;letter-spacing:.16em;font-weight:600;color:#999">ig @koast · yt / tiktok @prodbykoast</p>
  <p class="abs" style="right:${s}in;bottom:${s - 0.12}in;font-size:6.5pt;letter-spacing:.08em;color:#777">photo @jxgior</p>
</div></body></html>`
}

// ---------------- flyer B: paper, cut-out type, xerox hoodie, red block QR ----------------
function flyerB() {
  const W = 8.5 + 2 * BLEED, H = 11 + 2 * BLEED, s = BLEED + 0.4
  return base(W, H) + `
<div class="page" style="background:${PAPER};color:#000">
  <p class="abs up" style="left:0;width:${W}in;text-align:center;top:${BLEED - 0.3}in;font-size:224pt;font-weight:900;letter-spacing:-.075em;line-height:1">koast</p>
  <div class="abs" style="left:${s - 0.05}in;top:3.05in;width:6.1in;height:4.25in;transform:rotate(-2.2deg);background:#fff;padding:.09in;box-shadow:.03in .05in 0 rgba(0,0,0,.18)">
    <img src="${img('src/img/hoodie-xerox.png')}" style="display:block;width:100%;height:100%">
  </div>
  <div class="tape" style="left:${s + 0.3}in;top:2.92in;width:1.3in;height:.36in;transform:rotate(-14deg)"></div>
  <div class="tape" style="left:${s + 4.9}in;top:7.0in;width:1.25in;height:.36in;transform:rotate(-9deg)"></div>

  <div class="abs" style="right:${BLEED + 0.25}in;top:3.25in;width:1.85in;height:1.85in;border-radius:50%;background:${RED};color:#fff;transform:rotate(9deg);display:flex;align-items:center;justify-content:center;text-align:center">
    <p class="up" style="font-size:25pt;font-weight:900;letter-spacing:-.03em;line-height:.88">120M+<br><span style="font-size:10pt;letter-spacing:.14em;font-weight:800">streams</span></p>
  </div>
  <div class="abs up" style="right:${s}in;top:5.45in;width:1.7in;font-size:9pt;font-weight:800;letter-spacing:.1em;line-height:1.55;text-align:right">
    roddy ricch<br>e-40<br>yg<br>pnb rock<br>k camp<br><span style="color:${RED}">riaa gold</span>
  </div>

  <div class="abs" style="left:0;top:7.75in;width:${W}in;height:${H - 7.75}in;background:${RED}"></div>
  <div class="abs" style="left:${s}in;top:7.95in;width:2.95in;height:2.95in;background:#fff;z-index:2">
    <div class="qr" style="width:100%;height:100%">${qr(LINKS.flyer)}</div>
  </div>
  <div class="abs" style="left:${s + 3.25}in;top:8.0in;right:${s}in;color:#fff">
    <p class="up" style="font-size:62pt;font-weight:900;letter-spacing:-.055em;line-height:.82;color:#000">beats<br>for sale.</p>
    <p class="up" style="margin-top:.22in;font-size:11pt;font-weight:800;letter-spacing:.12em">scan · play · lease</p>
    <p style="margin-top:.05in;font-size:16pt;font-weight:800;letter-spacing:-.01em">koast.studio/beats</p>
    <p class="up" style="margin-top:.18in;font-size:7.5pt;letter-spacing:.16em;font-weight:700;color:#000">ig @koast · yt / tiktok @prodbykoast</p>
  </div>
  <div class="grain"></div>
</div></body></html>`
}

// ---------------- business card: front + back ----------------
function card() {
  const W = 3.5 + 2 * BLEED, H = 2 + 2 * BLEED, s = BLEED + 0.16
  return base(W, H) + `
<div class="page" style="background:#000;color:#fff">
  <img class="abs" src="${img('src/img/studio-xerox.png')}" style="right:-0.1in;top:-0.2in;height:${H + 0.4}in;opacity:.42;-webkit-mask-image:linear-gradient(to right,transparent,#000 45%);mask-image:linear-gradient(to right,transparent,#000 45%)">
  <div class="abs" style="left:0;top:0;width:${W * 0.62}in;height:${H}in;background:linear-gradient(to right,#000 55%,rgba(0,0,0,0))"></div>
  <img class="abs" src="${img('../public/assets/koast.studio-logo.png')}" style="left:${s + 0.02}in;top:${s + 0.1}in;width:1.75in">
  <p class="abs up" style="left:${s + 0.04}in;bottom:${s + 0.2}in;font-size:6pt;font-weight:700;letter-spacing:.16em;line-height:1.6">producer · songwriter · engineer<br><span style="color:${RED}">120M+ streams · riaa gold</span></p>
  <div class="abs" style="left:0;bottom:0;width:${W}in;height:${BLEED + 0.17}in;background:${RED}"></div>
</div>
<div class="page" style="background:#fff;color:#000">
  <div class="abs qr" style="left:${s - 0.04}in;top:${(H - 1.62) / 2}in;width:1.62in;height:1.62in">${qr(LINKS.card)}</div>
  <div class="abs" style="left:${s + 1.72}in;top:${s + 0.12}in;right:${s + 0.2}in">
    <p class="up" style="font-size:17pt;font-weight:900;letter-spacing:-.045em;line-height:.88">scan<br>for <span style="color:${RED}">beats.</span></p>
    <p style="margin-top:.12in;font-size:9.5pt;font-weight:800;letter-spacing:-.01em">koast.studio</p>
  </div>
  <p class="abs up" style="left:${s + 1.72}in;bottom:${s + 0.08}in;right:${s + 0.2}in;font-size:5.3pt;font-weight:700;letter-spacing:.08em;line-height:1.75;white-space:nowrap">ig @koast<br>yt · tiktok @prodbykoast<br>beats · production · mixing</p>
  <div class="abs" style="right:0;top:0;width:${BLEED + 0.17}in;height:${H}in;background:${RED}"></div>
</div></body></html>`
}

const JOBS = [
  { name: 'flyer-a-letter', make: flyerA, w: 8.75, h: 11.25, pages: 1 },
  { name: 'flyer-b-letter', make: flyerB, w: 8.75, h: 11.25, pages: 1 },
  { name: 'business-card', make: card, w: 3.75, h: 2.25, pages: 2, labels: ['front', 'back'] },
]

;(async () => {
  for (const url of Object.values(LINKS)) QR[url] = await QRCode.toString(url, { type: 'svg', errorCorrectionLevel: 'M', margin: 4, color: { dark: '#000000', light: '#ffffff' } })
  for (const j of JOBS) j.html = j.make()
  const browser = await chromium.launch()
  for (const j of JOBS) {
    fs.writeFileSync(path.join(OUT, `${j.name}.html`), j.html)
    // PDF: the print file (bleed included, trim = 0.125in in from each edge)
    const pdfPage = await browser.newPage()
    await pdfPage.setContent(j.html, { waitUntil: 'networkidle' })
    await pdfPage.evaluate(() => document.fonts.ready)
    if (!(await pdfPage.evaluate(() => document.fonts.check("900 40px 'Inter Tight'")))) throw new Error('Inter Tight did not load')
    await pdfPage.pdf({ path: path.join(OUT, `${j.name}.pdf`), width: `${j.w}in`, height: `${j.h}in`, printBackground: true, preferCSSPageSize: true })
    await pdfPage.close()
    // PNG at 300 dpi, one per page
    const dsf = 300 / 96
    const p = await browser.newPage({ viewport: { width: Math.round(j.w * 96), height: Math.round(j.h * 96) }, deviceScaleFactor: dsf })
    await p.setContent(j.html, { waitUntil: 'networkidle' })
    await p.evaluate(() => document.fonts.ready)
    const pages = await p.$$('.page')
    for (let i = 0; i < pages.length; i++) {
      const suffix = j.labels ? `-${j.labels[i]}` : ''
      await pages[i].screenshot({ path: path.join(OUT, `${j.name}${suffix}-300dpi.png`) })
    }
    await p.close()
    // previews: cut at the trim line, screen size (what it looks like after the printer trims it)
    const v = await browser.newPage({ viewport: { width: Math.round(j.w * 96), height: Math.round(j.h * 96) }, deviceScaleFactor: j.w > 5 ? 1.4 : 3 })
    await v.setContent(j.html, { waitUntil: 'networkidle' })
    await v.evaluate(() => document.fonts.ready)
    const vp = await v.$$('.page')
    for (let i = 0; i < vp.length; i++) {
      const box = await vp[i].boundingBox()
      const b = BLEED * 96
      const suffix = j.labels ? `-${j.labels[i]}` : ''
      await v.screenshot({ fullPage: true, path: path.join(OUT, 'preview', `${j.name}${suffix}.png`), clip: { x: box.x + b, y: box.y + b, width: box.width - 2 * b, height: box.height - 2 * b } })
    }
    await v.close()
    fs.unlinkSync(path.join(OUT, `${j.name}.html`))
  }
  await browser.close()
  console.log('built', JOBS.map((j) => j.name).join(', '))
})()
