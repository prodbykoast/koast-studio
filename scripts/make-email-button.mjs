// Renders the email button labels (emailButton in functions/_lib/sales-render.ts) as images: the site button's type
// (Inter Tight 600, 15px, #060606) on an opaque white ground, drawn at 2x and shown at 1x in a 20px-tall box. Gmail
// recolors live text but never an image, so the label stays dark on the white pill with nothing painted around it.
// Writes public/assets/email-btn-<slug>.png and prints the width to put in BUTTON_LABELS.
// Rerun after changing a label: node scripts/make-email-button.mjs
import { createRequire } from 'node:module'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const LABELS = ['Download your files']
const H = 20 // css px box height; 15px type, line-height 1, centred
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

const { chromium } = createRequire(import.meta.url)('playwright')
const browser = await chromium.launch()
const page = await browser.newPage({ deviceScaleFactor: 2 })
for (const label of LABELS) {
  await page.setContent(`<html><head><link href="https://fonts.googleapis.com/css2?family=Inter+Tight:wght@600&display=block" rel="stylesheet"></head>
<body style="margin:0;background:#ffffff"><span id="l" style="display:inline-block;height:${H}px;line-height:${H}px;font-family:'Inter Tight';font-weight:600;font-size:15px;letter-spacing:normal;color:#060606;background:#ffffff;white-space:nowrap">${label}</span></body></html>`, { waitUntil: 'networkidle' })
  await page.evaluate(() => document.fonts.ready)
  if (!(await page.evaluate(() => document.fonts.check("600 15px 'Inter Tight'")))) throw new Error('Inter Tight did not load')
  const el = page.locator('#l')
  const w = Math.ceil((await el.boundingBox()).width)
  await page.setViewportSize({ width: w, height: H })
  await page.screenshot({ path: join(ROOT, 'public', 'assets', `email-btn-${slug(label)}.png`), clip: { x: 0, y: 0, width: w, height: H }, omitBackground: false })
  console.log(`wrote public/assets/email-btn-${slug(label)}.png`, JSON.stringify({ label, w, h: H }))
}
await browser.close()
