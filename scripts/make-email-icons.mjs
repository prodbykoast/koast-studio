// Renders the social marks (src/components/social-marks.ts, the same data the site draws) as email-safe PNGs:
// white on an opaque black square, 2x for a 24px slot, so inverting mail clients can't wash them out.
// Writes public/assets/email-<label>.png. Rerun after changing the marks: node scripts/make-email-icons.mjs
import { buildSync } from 'esbuild'
import { createRequire } from 'node:module'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(mkdtempSync(join(tmpdir(), 'koast-icons-')), 'marks.cjs')
buildSync({ entryPoints: [join(ROOT, 'src/components/social-marks.ts')], bundle: true, platform: 'node', format: 'cjs', outfile: out, logLevel: 'silent' })
const { MARKS, markSvg } = createRequire(import.meta.url)(out)
const { chromium } = createRequire(import.meta.url)('playwright')

const SIZE = 24 // css px slot in the email
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: SIZE, height: SIZE }, deviceScaleFactor: 2 })
for (const label of Object.keys(MARKS)) {
  const m = MARKS[label]
  // fit the mark's own size inside the 24px square, centred
  const scale = Math.min(1, SIZE / Math.max(m.width, m.height))
  await page.setContent(`<html><body style="margin:0;background:#000000"><div style="width:${SIZE}px;height:${SIZE}px;display:grid;place-items:center;color:#ffffff;background:#000000"><div style="transform:scale(${scale});line-height:0">${markSvg(label)}</div></div></body></html>`)
  await page.screenshot({ path: join(ROOT, 'public', 'assets', `email-${label}.png`), omitBackground: false })
  console.log('wrote', `public/assets/email-${label}.png`)
}
await browser.close()
