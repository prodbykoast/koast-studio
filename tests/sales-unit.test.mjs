// Unit tests for the order-number generator and the email button, run against the real TypeScript sources
// (bundled on the fly with esbuild). No network, no database.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { buildSync } from 'esbuild'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(mkdtempSync(join(tmpdir(), 'koast-unit-')), 'lib.cjs')
buildSync({ stdin: { contents: "export * from './functions/_lib/sales'; export { emailButton, deliveryEmail, contentsLine, downloadPage, retentionNote, NO_FILES, RETENTION_NOTE, formatPath, licenseTable, licenseText, licensePdf, licenseCopy, GMAIL_BLEND_CSS, BUTTON_LABELS } from './functions/_lib/sales-render'; export { restateFee, fillTemplate, DEFAULT_TEMPLATES } from './functions/_lib/licenses'; export { landingSocials } from './functions/_lib/socials'; export { DEFAULTS } from './src/content/defaults'", resolveDir: ROOT, loader: 'ts' }, bundle: true, platform: 'node', format: 'cjs', outfile: out, logLevel: 'silent' })
const lib = createRequire(import.meta.url)(out)

const all = Array.from({ length: 900 }, (_, i) => `KST-${100 + i}`)

test('order numbers are KST- and three digits, from the whole 100-999 range', () => {
  const seen = new Set()
  for (let i = 0; i < 3000; i++) {
    const n = lib.pickOrderNumber([])
    assert.match(n, /^KST-\d{3}$/)
    assert.ok(lib.ORDER_RE.test(n))
    const v = Number(n.slice(4))
    assert.ok(v >= 100 && v <= 999, n)
    seen.add(n)
  }
  assert.ok(seen.size > 800, `random across the range (${seen.size} distinct of 900)`)
})

test('a number already taken is never picked; a full range returns null', () => {
  const taken = all.filter((n) => n !== 'KST-517')
  for (let i = 0; i < 50; i++) assert.equal(lib.pickOrderNumber(taken), 'KST-517')
  // older K- / KS- numbers can't collide with the new format and don't shrink it
  assert.equal(lib.pickOrderNumber([...taken, 'K-1A2B3C4D', 'KS-1A2B3C4D']), 'KST-517')
  assert.equal(lib.pickOrderNumber(all), null)
})

test('withOrderNumber retries on a unique-index collision and gets a different number', async () => {
  const stored = new Set(['KST-100'])
  let collide = true
  const tried = []
  const r = await lib.withOrderNumber(
    async () => [...stored],
    async (order) => {
      tried.push(order)
      if (collide) {
        // another sale grabbed this number between our read and our insert
        collide = false
        stored.add(order)
        throw new Error('D1_ERROR: UNIQUE constraint failed: sales.order_no: SQLITE_CONSTRAINT')
      }
      if (stored.has(order)) throw new Error('UNIQUE constraint failed: sales.order_no')
      stored.add(order)
      return 'ok'
    },
  )
  assert.equal(r.value, 'ok')
  assert.equal(r.attempts, 2)
  assert.equal(tried.length, 2)
  assert.notEqual(tried[0], tried[1], 'the retry picks a number that is not the collided one')
  assert.equal(r.order, tried[1])
})

test('withOrderNumber gives up after ORDER_TRIES collisions, rethrows other errors, reports exhaustion', async () => {
  let n = 0
  await assert.rejects(
    lib.withOrderNumber(async () => [], async () => {
      n++
      throw new Error('UNIQUE constraint failed: sales.order_no')
    }),
    /UNIQUE/,
  )
  assert.equal(n, lib.ORDER_TRIES)
  n = 0
  await assert.rejects(lib.withOrderNumber(async () => [], async () => (n++, Promise.reject(new Error('disk full')))), /disk full/)
  assert.equal(n, 1, 'other errors are not retried')
  assert.deepEqual(await lib.withOrderNumber(async () => all, async () => 'never'), { exhausted: true })
})

test('orderFor prefers the stored KST number; older sales keep K- / KS-; orderQuery parses all three', () => {
  const id = 's_1a2b3c4d0000000000000000'
  assert.equal(lib.orderFor({ id, order_no: 'KST-482' }), 'KST-482')
  assert.equal(lib.orderFor({ id, order_no: null, license_terms: 'x' }), 'K-1A2B3C4D')
  assert.equal(lib.orderFor({ id, license_terms: 'Order KS-1A2B3C4D, dated' }), 'KS-1A2B3C4D')
  for (const q of ['KST-482', 'kst-482', 'KST 482', 'kst482']) assert.deepEqual(lib.orderQuery(q), { kst: 'KST-482' }, q)
  for (const q of ['K-1A2B3C4D', 'ks-1a2b3c4d', '1A2B3C4D']) assert.deepEqual(lib.orderQuery(q), { code: '1a2b3c4d' }, q)
  for (const q of ['KST-48', 'KST-4821', 'K-123', 'night drive']) assert.equal(lib.orderQuery(q), null, q)
})

test('email button is the site .btn-solid: white pill, black text, Inter Tight 600 15px, line-height 1, 48px', () => {
  const css = readFileSync(join(ROOT, 'src', 'index.css'), 'utf8')
  const solid = css.slice(css.indexOf('.btn-solid {'), css.indexOf('}', css.indexOf('.btn-solid {')))
  // the values copied from the site, checked against the site CSS so the two can't drift apart silently
  for (const d of ['min-height: 48px', 'padding: 0 1.5rem', 'border-radius: var(--radius-pill)', 'background: var(--color-white)', 'color: var(--color-ink)', 'font-weight: 600', 'font-size: 0.9375rem', 'line-height: 1', 'text-transform: lowercase']) assert.ok(solid.includes(d), `site .btn-solid has ${d}`)
  assert.ok(!/letter-spacing/.test(solid), 'site button sets no letter-spacing')
  assert.match(css, /--font-sans: "Inter Tight", ui-sans-serif, system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif/)

  const html = lib.emailButton('https://koast.studio/d/abc', 'download')
  const a = html.match(/<a class="btn" href="https:\/\/koast\.studio\/d\/abc" style="([^"]+)">download<\/a>/)?.[1]
  assert.ok(a, html)
  const style = Object.fromEntries(a.split(';').filter(Boolean).map((d) => d.split(/:(.*)/s).slice(0, 2).map((x) => x.trim())))
  assert.equal(style['background-color'], '#ffffff !important')
  assert.equal(style['background-image'], 'linear-gradient(#ffffff,#ffffff) !important', 'the white fill is locked as an image too (Gmail inverts colours, not images)')
  assert.equal(style.color, '#060606 !important')
  assert.equal(style['border-radius'], '999px')
  assert.equal(style['font-family'], `'Inter Tight', ui-sans-serif, system-ui, -apple-system, 'Helvetica Neue', Arial, sans-serif`)
  assert.equal(style['font-size'], '15px')
  assert.equal(style['font-weight'], '600')
  assert.equal(style['line-height'], '15px', 'line-height 1 at 15px')
  assert.equal(style['letter-spacing'], 'normal')
  assert.equal(style['text-transform'], 'lowercase')
  assert.equal(style.padding, '16px 24px 17px', '0 1.5rem sides; 16 + 15 + 17 = 48px tall')
  assert.equal(style['-webkit-tap-highlight-color'], 'transparent', 'no tap highlight')
  assert.ok(html.startsWith('<table role="presentation"'), 'table-based')
  // bulletproof: the white and the radius live on the link alone; the cell and table behind it are the card's black
  assert.match(html, /<td class="btn-cell" bgcolor="#000000" style="padding:0;background-color:#000000 !important;background-image:linear-gradient\(#000000,#000000\) !important;">/)
  assert.ok(!/btn-ring/.test(html), 'no white ring cell (the grey box in Gmail)')
  assert.deepEqual([...html.matchAll(/bgcolor="([^"]+)"/g)].map((m) => m[1]), ['#000000', '#000000'], 'no white or grey cell / table background')
  assert.deepEqual([...html.matchAll(/<(td|table)\b[^>]*>/g)].filter((m) => /radius|#ffffff/.test(m[0])), [], 'no radius or white on any cell or table')
  // Outlook desktop: a VML roundrect to the same link, hidden from every other client
  assert.ok(html.includes('<!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="https://koast.studio/d/abc" style="height:48px;v-text-anchor:middle;'), 'VML fallback')
  assert.ok(html.includes('arcsize="50%" stroke="f" fillcolor="#ffffff"><w:anchorlock/><center style="color:#060606;') && html.includes('>download</center></v:roundrect><![endif]--><!--[if !mso]><!--><a class="btn"') && html.includes('</a><!--<![endif]--></td>'))
})

test('amount display: one rule for every combination of method, amount and Other label', () => {
  const s = (payment_method, amount_cents, extra = {}) => ({ payment_method, amount_cents, currency: 'usd', payment_label: '', amount_omitted: 0, ...extra })
  const rows = [
    // [sale, paidText, feeText]
    [s('free', 0), 'Free', 'free'],
    [s('free', 0, { amount_omitted: 1 }), 'Free', 'free'],
    [s('zelle', 5000), '$50.00 · Zelle', '$50.00'],
    [s('zelle', 0), '$0.00 · Zelle', '$0.00'],
    [s('zelle', 0, { amount_omitted: 1 }), null, ''],
    [s('other', 0, { payment_label: 'Forearm Tattoo' }), 'Forearm Tattoo', 'Forearm Tattoo'],
    [s('other', 0, { payment_label: 'Forearm Tattoo', amount_omitted: 1 }), 'Forearm Tattoo', 'Forearm Tattoo'],
    [s('other', 7500, { payment_label: 'Forearm Tattoo' }), '$75.00 · Forearm Tattoo', '$75.00 (Forearm Tattoo)'],
    [s('stripe', 2500), '$25.00 · Stripe', '$25.00'],
  ]
  for (const [sale, paid, fee] of rows) {
    assert.equal(lib.paidText(sale), paid, JSON.stringify(sale))
    assert.equal(lib.feeText(sale), fee, JSON.stringify(sale))
    // a $0 or blank sale is never called free unless the free method was picked
    if (sale.payment_method !== 'free') assert.ok(!/free/i.test(`${paid} ${fee}`), JSON.stringify(sale))
  }
  assert.equal(lib.feeText(s('venmo', 9000), 2), '$90.00 order total')
  assert.equal(lib.feeText(s('other', 0, { payment_label: 'Trade' }), 2), 'Trade', 'no "order total" without an amount')
})

test('restateFee: swaps, adds and drops the license fee sentence (draft amount / method edits)', () => {
  const base = 'Order KST-100, dated May 1, 2026.\nLicensor: Koast. Licensee: Ann.\nBeat: "Gold". Fee: {{amount}}.\n\nKoast grants Ann...'
  const filled = (amount) => lib.fillTemplate(base, { customer: 'Ann', beat: 'Gold', date: 'May 1, 2026', amount, order: 'KST-100' })
  // swap: $50 -> $75
  assert.equal(lib.restateFee(filled('$50.00'), '$50.00', '$75.00'), filled('$75.00'))
  // to a label, and to one with parentheses and $ (regex-special characters stay literal)
  assert.equal(lib.restateFee(filled('$50.00'), '$50.00', 'Forearm Tattoo'), filled('Forearm Tattoo'))
  assert.equal(lib.restateFee(filled('$120.00 order total (Service)'), '$120.00 order total (Service)', '$0.00'), filled('$0.00'))
  // blank amount (no fee sentence) -> an amount: the sentence comes back on the beat line
  assert.equal(filled(''), 'Order KST-100, dated May 1, 2026.\nLicensor: Koast. Licensee: Ann.\nBeat: "Gold".\n\nKoast grants Ann...')
  assert.equal(lib.restateFee(filled(''), '', '$40.00'), filled('$40.00'))
  // an amount -> blank: the sentence goes (never "Fee: ." or an invented $0)
  assert.equal(lib.restateFee(filled('$40.00'), '$40.00', ''), filled(''))
  // nothing to do
  assert.equal(lib.restateFee(filled('$40.00'), '$40.00', '$40.00'), filled('$40.00'))
  assert.equal(lib.restateFee(filled(''), '', ''), filled(''))
})

test('no files: the page and the email mark the same beats with the same words', () => {
  const sale = { id: 's_' + '1'.repeat(24), order_no: 'KST-321', customer_name: 'Ann Lee', customer_email: 'ann@example.com', created_at: '2026-05-01T10:00:00Z', paid_at: '2026-05-01T10:00:00Z', payment_method: 'zelle', payment_label: '', amount_cents: 5000, amount_omitted: 0, currency: 'usd', license_terms: 'x', beat_title: 'One' }
  const item = (id, t) => ({ id, beat_title: t, beat_ref: null, license_name: 'Lease', license_type: 'lease', license_version: 1, license_terms: 'terms', custom_terms: '' })
  const a = item('i_a', 'One'), b = item('i_b', 'Two')
  const file = { id: 'f_' + 'a'.repeat(24), item_id: 'i_a', filename: 'one.mp3', kind: 'mp3', size: 2048 }
  assert.equal(lib.NO_FILES, 'no files')
  // mixed: beat Two has no files
  const page = lib.downloadPage(sale, [a, b], [file], 'TOKEN')
  assert.ok(page.includes('<span class="item-title">One</span> <span class="tier">· Lease</span>'))
  assert.ok(page.includes('<span class="item-title">Two</span> <span class="tier">· Lease · no files</span>'))
  const mail = lib.deliveryEmail({ sale, items: [a, b], url: 'https://x/d/T', origin: 'https://x', fileCount: 1, fileCounts: { i_a: 1, i_b: 0 }, contents: { i_a: ['mp3'] } })
  // the email lists the same beats, what is in each, and marks the bare one the same way (no license names)
  assert.ok(mail.text.includes('\nOne\nMP3\n') && mail.text.includes('\nTwo\nno files\n'))
  assert.ok(mail.html.includes('>no files</p>') && !/lease/i.test(mail.html + mail.text))
  assert.ok(mail.text.includes(lib.RETENTION_NOTE) && page.includes('the link works for 1 year'))
  // none has files: nothing to contrast, so no beat is marked and nothing says "files"
  const only = lib.downloadPage(sale, [a, b], [], 'TOKEN')
  assert.ok(only.includes('<h1>your licenses.</h1>') && !only.includes('no files') && !/your files/.test(only))
  const m2 = lib.deliveryEmail({ sale, items: [a], url: 'https://x/d/T', origin: 'https://x', fileCount: 0, fileCounts: { i_a: 0 } })
  // a sale with no files at all: same subject and button, the item has no contents line, nothing says "no files"
  assert.equal(m2.subject, 'Your files are ready')
  assert.ok(m2.text.includes('YOUR ORDER\nOne\n$50.00\n') && m2.text.includes('\nDownload your files: https://x/d/T\n'))
  assert.ok(m2.text.includes('everything for your order is on your download page.') && !/no files/.test(m2.text + m2.html))
})

test('license documents name the license without its version; the version stays on the data', () => {
  const sale = { id: 's_' + '2'.repeat(24), order_no: 'KST-222', customer_name: 'Ann', customer_email: 'ann@example.com', created_at: '2026-05-01T10:00:00Z', paid_at: '2026-05-01T10:00:00Z', payment_method: 'zelle', payment_label: '', amount_cents: 5000, amount_omitted: 0, currency: 'usd', license_terms: 'x', beat_title: 'One', license_version: 7 }
  const item = { id: 'i_a', beat_title: 'One', beat_ref: null, license_name: 'Lease', license_type: 'lease', license_version: 7, license_terms: 'terms', custom_terms: '' }
  const rows = lib.licenseTable(sale, item, [item])
  assert.deepEqual(rows.find(([k]) => k === 'License'), ['License', 'Lease'])
  const txt = lib.licenseText(sale, item, [item])
  assert.ok(txt.split('\n').includes('License: Lease') && !/\bv7\b|\(v|version/i.test(txt))
  assert.equal(item.license_version, 7, 'the input is not changed')
})

/* ---- license details stacked, one page per license type, collapsed license on the download page ---- */

const realSale = { id: 's_' + '3'.repeat(24), order_no: 'KST-480', customer_name: 'Jordan Ellis-Whitfield', customer_email: 'jordan.ellis.whitfield@example.com', created_at: '2026-05-01T10:00:00Z', paid_at: '2026-05-01T10:00:00Z', payment_method: 'other', payment_label: 'Forearm Tattoo', amount_cents: 7500, amount_omitted: 0, currency: 'usd', beat_title: 'Midnight Coastline' }
const realCustom = 'Split: 50/50 publishing between Koast and the artist. Credit "prod. koast" on every platform. Master stays with the artist; Koast keeps the beat. Sync placements need written approval first.'
const realItem = (type, version = 2) => {
  const t = lib.DEFAULT_TEMPLATES[type]
  const terms = lib.fillTemplate(t.body, { customer: realSale.customer_name, beat: 'Midnight Coastline', date: 'May 1, 2026', amount: '$75.00 (Forearm Tattoo)', order: 'KST-480' })
  return { id: 'i_1', beat_title: 'Midnight Coastline', beat_ref: 'BS-1234567', license_name: t.name, license_type: type, license_version: version, license_terms: terms, custom_terms: realCustom }
}
const pdfText = (bytes) => [...Buffer.from(bytes).toString('latin1').matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map((m) => m[1].replace(/\\(.)/g, '$1')).join('\n')
const LABEL = /\b[vV]\d+\b|\bversion\s+\d+\b/i

test('license details: order, date, licensor, licensee, beat, fee, in that order, one field per row', () => {
  const item = realItem('lease')
  const keys = lib.licenseTable(realSale, item, [item]).map(([k]) => k)
  assert.deepEqual(keys, ['Order', 'Date', 'Licensor', 'Licensee', 'Beat', 'Fee', 'License'])
  const two = { ...item, id: 'i_2', beat_title: 'Harbor Lights' }
  assert.deepEqual(lib.licenseTable(realSale, item, [item, two]).map(([k]) => k), ['Order', 'Date', 'Licensor', 'Licensee', 'Beat 1 of 2', 'Beat 2 of 2', 'Fee', 'License'])
  // txt: "Label: value", one per line, no padded columns
  const txt = lib.licenseText(realSale, item, [item]).split('\n')
  const at = (k) => txt.findIndex((l) => l.startsWith(`${k}: `))
  const idx = ['Order', 'Date', 'Licensor', 'Licensee', 'Beat', 'Fee'].map(at)
  assert.ok(idx.every((n, i) => n > 0 && (i === 0 || n === idx[i - 1] + 1)), `consecutive lines, in order: ${idx}`)
  assert.equal(txt[at('Order')], 'Order: KST-480')
  assert.ok(!txt.some((l) => /^(Order|Date|Licensor|Licensee|Beat|Fee)\s{2,}/.test(l)), 'no column padding')
  // pdf: each label sits above its value at the same left edge (stacked, not side by side)
  const content = Buffer.from(lib.licensePdf(realSale, item, [item])).toString('latin1')
  const pos = (s) => content.match(new RegExp(`([\\d.]+) ([\\d.]+) Td \\(${s.replace(/[()]/g, '\\$&')}\\) Tj`))?.slice(1).map(Number)
  const order = pos('ORDER'), value = pos('KST-480'), date = pos('DATE')
  assert.ok(order && value && date, 'labels and values drawn')
  assert.equal(order[0], value[0], 'label and value share the left edge')
  assert.ok(order[1] > value[1] && value[1] > date[1], 'label, then its value below it, then the next field')
})

test('every license type renders to exactly one page, with no version label (single and multi-beat)', () => {
  const types = Object.keys(lib.DEFAULT_TEMPLATES)
  assert.deepEqual(types.sort(), ['custom', 'exclusive', 'lease', 'sync', 'unlimited'].sort())
  for (const type of types) {
    const item = realItem(type, 12)
    const two = { ...realItem('lease', 12), id: 'i_2', beat_title: 'Harbor Lights' }
    for (const items of [[item], [item, two]]) {
      const pdf = Buffer.from(lib.licensePdf(realSale, item, items)).toString('latin1')
      assert.equal(pdf.match(/\/Count (\d+)/)?.[1], '1', `${type} (${items.length} beat${items.length > 1 ? 's' : ''}) is one page`)
      const text = pdfText(lib.licensePdf(realSale, item, items))
      assert.ok(!LABEL.test(text), `${type} pdf has no version label`)
      assert.ok(!LABEL.test(lib.licenseText(realSale, item, items)), `${type} txt has no version label`)
      // nothing substantive dropped: every paragraph of the license copy after the facts is in the pdf
      const body = lib.licenseCopy(realSale, item, items).body
      for (const para of body.split(/\n\s*\n/)) {
        const words = para.replace(/\s+/g, ' ').trim().split(' ').slice(0, 6).join(' ')
        assert.ok(text.replace(/\s+/g, ' ').includes(words), `${type}: "${words}" kept`)
      }
      assert.ok(text.includes('CUSTOM TERMS') && text.replace(/\s+/g, ' ').includes('Split: 50/50 publishing'), `${type}: custom terms kept`)
    }
  }
})

test('the facts paragraph is dropped only when it matches the details exactly', () => {
  const item = realItem('lease')
  const c = lib.licenseCopy(realSale, item, [item])
  assert.equal(c.condensed, true)
  assert.equal(c.title, 'LEASE LICENSE (NON-EXCLUSIVE)')
  assert.ok(!c.body.includes('Order KST-480') && c.body.startsWith('Koast grants'))
  // a different name in the stored copy than on the sale: nothing is dropped
  const other = lib.licenseCopy({ ...realSale, customer_name: 'Someone Else' }, item, [item])
  assert.equal(other.condensed, false)
  assert.ok(other.body.startsWith('Order KST-480'))
})

test('download page: each license is a collapsed summary with licensor/licensee, pdf/txt buttons, and the full text only when expanded', () => {
  const item = realItem('unlimited', 9)
  const page = lib.downloadPage(realSale, [item], [], 'TOKEN')
  assert.ok(page.includes('<p class="lic-sum">Unlimited · non-exclusive, with stems · custom terms</p>'), page.slice(page.indexOf('lic-sum') - 20, page.indexOf('lic-sum') + 160))
  const dl = page.match(/<dl class="lic-facts">([\s\S]*?)<\/dl>/)?.[1]
  // order, date, beat and fee sit in the order block at the top: not repeated here
  assert.deepEqual([...dl.matchAll(/<dt>([^<]+)<\/dt>/g)].map((m) => m[1]), ['Licensor', 'Licensee'])
  assert.ok(page.includes('<a class="btn" href="/d/TOKEN/pdf" download aria-label="pdf: Midnight Coastline">pdf</a>'), 'pdf button')
  assert.ok(page.includes('<a class="btn" href="/d/TOKEN/txt" download aria-label="txt: Midnight Coastline">txt</a>'), 'txt button')
  assert.match(page, /<details class="lic-full"><summary class="btn-line"><span class="when-closed">read the full terms<\/span>/)
  assert.ok(!/<details class="lic-full" open/.test(page), 'collapsed by default')
  const full = page.slice(page.indexOf('<details class="lic-full">'))
  assert.ok(full.includes('Koast grants') && full.includes('custom terms') && full.includes('Split: 50/50'), 'the full text and custom terms live inside the details')
  assert.ok(!page.slice(0, page.indexOf('<details class="lic-full">')).includes('Koast grants'), 'not shown outside it')
  assert.ok(page.indexOf('/d/TOKEN/pdf') < page.indexOf('<details class="lic-full">'), 'downloads sit above, visible while collapsed')
  const visible = page.replace(/<style[\s\S]*?<\/style>/, '').replace(/<[^>]+>/g, ' ')
  assert.ok(!LABEL.test(visible), 'no version label on the page')
})

test('email button reads "Download your files", full width, and carries the Gmail dark-mode lock (gradient fill, label as an image, no highlight)', () => {
  const item = realItem('lease')
  const mail = lib.deliveryEmail({ sale: realSale, items: [item], url: 'https://x/d/T', origin: 'https://x', fileCount: 1, fileCounts: { i_1: 1 } })
  const main = mail.html.match(/<a class="btn" href="https:\/\/x\/d\/T" style="([^"]+)">([\s\S]*?)<\/a>/)
  assert.ok(main, 'main button')
  assert.ok(main[1].includes('background-image:linear-gradient(#ffffff,#ffffff) !important'), 'gradient-locked white')
  assert.ok(main[1].startsWith('display:block;text-align:center;') && main[1].includes('text-transform:none;'), 'full width, the label as written')
  // the label is an image: dark on opaque white, retina (2x file, 1x box), alt = the label in the same type and ink
  assert.equal(main[2], `<img src="https://x/assets/email-btn-download-your-files.png" width="133" height="20" alt="Download your files" style="display:block;margin:0 auto;width:133px;height:20px;border:0;font-family:'Inter Tight', ui-sans-serif, system-ui, -apple-system, 'Helvetica Neue', Arial, sans-serif;font-size:15px;font-weight:600;line-height:20px;color:#060606 !important;">`)
  assert.ok(main[1].includes('padding:14px 24px;'), '14 + 20 + 14 = 48px tall')
  assert.deepEqual(lib.BUTTON_LABELS['Download your files'], { file: 'email-btn-download-your-files.png', w: 133 })
  const png = readFileSync(join(ROOT, 'public', 'assets', 'email-btn-download-your-files.png'))
  assert.equal(png.readUInt32BE(16), 266, '2x width')
  assert.equal(png.readUInt32BE(20), 40, '2x height')
  assert.ok(!/class="bl"|\.bl\{|background-clip|text-fill-color/.test(mail.html), 'no live-text label lock')
  assert.equal((mail.html.match(/<a class="btn"/g) ?? []).length, 1, 'the only button')
  // the highlight is gone: no blend spans in the button, no span backgrounds behind the label, no hover/active/focus effects
  assert.ok(!/class="b(m|df|t)"|\.b(m|df|t)\{/.test(mail.html) && !/<a class="btn"[^>]*>[\s\S]*?(mix-blend|<span)[\s\S]*?<\/a>/.test(mail.html), 'no blend highlight spans')
  assert.ok(!/\.btn:(hover|active|focus)|a:hover/.test(mail.html), 'no hover / press highlight')
  assert.ok(mail.text.includes('\nDownload your files: https://x/d/T\n'), 'the plain text carries the link')
  // the other pills keep the site's lowercase button style
  assert.match(lib.emailButton('https://x', 'download'), /text-transform:lowercase;/)
})

test('email button stays a white pill with dark "download" text under simulated Gmail dark-mode inversion', async () => {
  const { chromium } = createRequire(import.meta.url)('playwright')
  const item = realItem('lease')
  const mail = lib.deliveryEmail({ sale: realSale, items: [item], url: 'https://x/d/T', origin: 'https://x', fileCount: 1, fileCounts: { i_1: 1 } })
  // Gmail-style forced dark: inline colours and bgcolor attributes are inverted, images (gradients) and the <style>
  // block are not, and the body is wrapped after a <u> (what `u + .body` targets). A control pill with no lock shows
  // the inversion is real. This is a simulation of Gmail's behaviour, not Gmail itself.
  const inv = (hex) => {
    const h = hex.length === 4 ? hex.slice(1).split('').map((c) => c + c).join('') : hex.slice(1)
    return '#' + [0, 2, 4].map((i) => (255 - parseInt(h.slice(i, i + 2), 16)).toString(16).padStart(2, '0')).join('')
  }
  const invertStyle = (st) => st.replace(/(^|;)(\s*(?:color|background-color|background)\s*:\s*)(#[0-9a-fA-F]{6}|#[0-9a-fA-F]{3})\b/g, (_, a, b, c) => a + b + inv(c))
  const control = '<p><a id="control" style="display:inline-block;background-color:#ffffff;color:#060606;padding:15px 24px;border-radius:999px;font:600 15px sans-serif">control</a></p>'
  const dark = mail.html
    .replace(/<link[^>]+>/, '')
    .replace(/(<body [^>]*>)/, '$1' + control)
    .replace(/ style="([^"]*)"/g, (_, st) => ` style="${invertStyle(st)}"`)
    .replace(/ bgcolor="(#[0-9a-fA-F]{6})"/g, (_, c) => ` bgcolor="${inv(c)}"`)
    .replace(/(<td\b[^>]*style="[^"]*?)border-radius:[^;"]*;?/g, '$1') // Gmail drops a cell's radius: a white or grey cell would show as a box
    .replace(/<body ([^>]*)>/, '<body><u></u><div $1>')
    .replace('</body>', '</div></body>')
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 600, height: 900 } })
    await page.route(/^https?:/, (r) => { // fixture addresses only: nothing leaves the machine; the label image is served from public/
      const m = r.request().url().match(/^https:\/\/x\/assets\/(email-btn-[a-z-]+\.png)$/)
      return m ? r.fulfill({ contentType: 'image/png', body: readFileSync(join(ROOT, 'public', 'assets', m[1])) }) : r.abort()
    })
    const measure = async (html) => {
      await page.setContent(html)
      return page.evaluate(async () => {
        const out = {}
        for (const [key, sel] of [['btn', 'a.btn[href="https://x/d/T"]'], ['control', '#control']]) {
          const el = document.querySelector(sel)
          if (!el) continue
          const r = el.getBoundingClientRect()
          out[key] = { x: r.x, y: r.y, w: r.width, h: r.height }
        }
        return out
      })
    }
    const shoot = async (box) => {
      const png = await page.screenshot({ clip: { x: box.x, y: box.y, width: box.w, height: box.h } })
      return page.evaluate(async (b64) => {
        const img = new Image()
        img.src = 'data:image/png;base64,' + b64
        await img.decode()
        const c = document.createElement('canvas')
        c.width = img.width; c.height = img.height
        const g = c.getContext('2d')
        g.drawImage(img, 0, 0)
        const d = g.getImageData(0, 0, c.width, c.height).data
        let light = 0, dark = 0, total = 0
        for (let i = 0; i < d.length; i += 4) {
          const l = (d[i] + d[i + 1] + d[i + 2]) / 3
          total++
          if (l > 235) light++
          if (l < 90) dark++
        }
        // the middle of the pill's left padding: background colour
        const mid = ((Math.floor(c.height / 2) * c.width) + 6) * 4
        return { light: light / total, dark: dark / total, bg: [d[mid], d[mid + 1], d[mid + 2]] }
      }, png.toString('base64'))
    }
    // normal render: white pill, dark text
    const normal = await measure(mail.html.replace(/<link[^>]+>/, ''))
    const n = await shoot(normal.btn)
    assert.deepEqual(n.bg, [255, 255, 255])
    assert.ok(n.light > 0.6 && n.dark > 0.03, `normal: white with dark text ${JSON.stringify(n)}`)
    // simulated Gmail dark
    const boxes = await measure(dark)
    const c = await shoot(boxes.control)
    assert.ok(c.bg.every((v) => v < 40), `the control pill is inverted to dark ${JSON.stringify(c)}`)
    const g = await shoot(boxes.btn)
    assert.deepEqual(g.bg, [255, 255, 255], 'the pill stays white')
    assert.ok(g.light > 0.6, `mostly white ${JSON.stringify(g)}`)
    assert.ok(g.dark > 0.03, `with dark text on it ${JSON.stringify(g)}`)
    // and the text pixels are the dark ones: no light-on-white (the text would vanish)
    assert.ok(await page.evaluate(() => document.querySelector('a.btn img').naturalWidth === 266), 'the label image loaded')
    // no highlight box: just outside the label image and at its corners, the pill's plain white
    const lb = await page.evaluate(() => { const r = document.querySelector('a.btn img').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height } })
    const ring = await page.evaluate(async ({ b64, b }) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode()
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height
      const g = c.getContext('2d'); g.drawImage(img, 0, 0)
      const px = (x, y) => Array.from(g.getImageData(Math.round(x), Math.round(y), 1, 1).data.slice(0, 3))
      return [px(b.x - 4, b.y + b.h / 2), px(b.x + b.w + 4, b.y + b.h / 2), px(b.x + 1, b.y + 1), px(b.x + b.w - 2, b.y + b.h - 2)]
    }, { b64: (await page.screenshot()).toString('base64'), b: lb })
    assert.ok(ring.every((p) => p.every((v) => v === 255)), `no box around the label ${JSON.stringify(ring)}`)
    // no grey / white box around the pill: just outside it (3px off each side) and in its square corners (outside the
    // round ends) the pixels are the card's black, normal and simulated Gmail dark
    const halo = async (html) => {
      const box = (await measure(html)).btn
      const png = await page.screenshot()
      return page.evaluate(async ({ b64, b }) => {
        const img = new Image()
        img.src = 'data:image/png;base64,' + b64
        await img.decode()
        const c = document.createElement('canvas')
        c.width = img.width; c.height = img.height
        const g = c.getContext('2d')
        g.drawImage(img, 0, 0)
        const px = (x, y) => Array.from(g.getImageData(Math.round(x), Math.round(y), 1, 1).data.slice(0, 3))
        const r = b.x + b.w, btm = b.y + b.h, my = b.y + b.h / 2, mx = b.x + b.w / 2
        return [px(b.x + 2, b.y + 2), px(r - 3, b.y + 2), px(b.x + 2, btm - 3), px(r - 3, btm - 3), px(b.x - 3, my), px(r + 3, my), px(mx, b.y - 3), px(mx, btm + 3)]
      }, { b64: png.toString('base64'), b: box })
    }
    for (const [label, html] of [['normal', mail.html.replace(/<link[^>]+>/, '')], ['gmail dark sim', dark]]) {
      const pts = await halo(html)
      assert.ok(pts.every((p) => p.every((v) => v < 24)), `${label}: corners and edges around the pill are black, no box ${JSON.stringify(pts)}`)
    }
    if (process.env.SALES_SHOTS) {
      await page.locator('a.btn[href="https://x/d/T"]').screenshot({ path: join(process.env.SALES_SHOTS, 'email-button-gmail-dark-sim.png') })
      await page.locator('#control').screenshot({ path: join(process.env.SALES_SHOTS, 'email-button-control-inverted.png') })
    }
  } finally {
    await browser.close()
  }
})

/* ---- email + download page: no header, item then order, "license" at most twice, pdf/txt, landing socials ---- */

// Reader-visible words: the visible text plus alt/aria-label/title (what a screen reader or a blocked-image client
// shows), without <style>. On the page the license document itself (inside "read the full terms") is the license,
// not page copy, so it is left out. Standalone words only: licensee/licensor are different words.
const visibleWords = (html) => html
  .replace(/<style[\s\S]*?<\/style>/g, ' ')
  .replace(/<div class="terms">[\s\S]*?<\/div>/g, ' ')
  .replace(/<title>([^<]*)<\/title>/, ' $1 ')
  .replace(/<[^>]*?\b(?:alt|aria-label|title)="([^"]*)"[^>]*>/g, ' $1 ')
  .replace(/<[^>]+>/g, ' ')
const licenseWords = (t) => (t.match(/\blicenses?\b/gi) ?? []).length
const shapes = () => {
  const a = realItem('unlimited'), b = { ...realItem('lease'), id: 'i_2', beat_title: 'Harbor Lights', custom_terms: '' }
  const f = (id, item) => ({ id: 'f_' + id.repeat(24), item_id: item, filename: `${item}.mp3`, kind: 'mp3', size: 4096 })
  return {
    'one beat with files': [[a], [f('a', 'i_1')], { i_1: 1 }],
    'two beats with files': [[a, b], [f('a', 'i_1'), f('b', 'i_2')], { i_1: 1, i_2: 1 }],
    'mixed (one beat without files)': [[a, b], [f('a', 'i_1')], { i_1: 1, i_2: 0 }],
    'one beat, no files': [[a], [], { i_1: 0 }],
    'two beats, no files': [[a, b], [], { i_1: 0, i_2: 0 }],
  }
}
const SOC = [{ label: 'instagram', href: 'https://www.instagram.com/koast' }, { label: 'tiktok', href: 'https://www.tiktok.com/@prodbykoast' }, { label: 'youtube', href: 'https://www.youtube.com/@prodbykoast' }]

// any license wording, in either spelling, or the license types / terms by name
const LICENSE_WORDS = /licen[cs]e|licensor|licensee|\bterms?\b|\blease\b|\bunlimited\b|\bexclusive\b|\bnon-exclusive\b/i

test('the email never mentions the license (html and text, every sale shape); the download page still shows it', () => {
  for (const [name, [items, files, counts]] of Object.entries(shapes())) {
    const n = Object.values(counts).reduce((x, y) => x + y, 0)
    const mail = lib.deliveryEmail({ sale: realSale, items, url: 'https://x/d/T', origin: 'https://x', fileCount: n, fileCounts: counts, socials: SOC })
    const html = mail.html.replace(/<style[\s\S]*?<\/style>/g, ' ') // css class names aside, everything a client could show
    assert.ok(!LICENSE_WORDS.test(html), `${name}: email html says "${html.match(LICENSE_WORDS)?.[0]}"`)
    assert.ok(!LICENSE_WORDS.test(mail.text), `${name}: email text says "${mail.text.match(LICENSE_WORDS)?.[0]}"`)
    assert.ok(!LICENSE_WORDS.test(mail.subject), `${name}: subject`)
    assert.ok(!/\/(?:pdf|txt)(?:-\d+)?"|license\.(?:pdf|txt)/.test(mail.html + mail.text), `${name}: no license file links`)
    assert.ok(!mail.text.includes(realCustom) && !mail.html.includes('Split: 50/50'), `${name}: no custom terms`)
    // the license lives on the download page, where it is unchanged
    const page = lib.downloadPage(realSale, items, files, 'T', {}, SOC)
    assert.ok(page.includes('<div class="license">') && page.includes('>pdf</a>') && page.includes('>txt</a>') && page.includes('read the full terms'), `${name}: page keeps the license`)
    const p = licenseWords(visibleWords(page))
    assert.ok(p <= 2, `${name}: page says "license" ${p} times`)
  }
  assert.ok(LICENSE_WORDS.test('Licence') && LICENSE_WORDS.test('your LICENSE') && LICENSE_WORDS.test('Lease'), 'the check catches it')
})

test('email: subject, then logo, order confirmed (date, no order number), lowercase name, items with cover, button, payment, help, footer', () => {
  const [items, , counts] = shapes()['two beats with files']
  const covers = { i_1: 'https://x/cover/a', i_2: 'https://x/cover/b' }
  const mail = lib.deliveryEmail({ sale: realSale, items, url: 'https://x/d/T', origin: 'https://x', fileCount: 3, fileCounts: counts, contents: { i_1: ['mp3', 'stems', 'wav'], i_2: ['mp3'] }, covers, socials: SOC })
  assert.equal(mail.subject, 'Your files are ready')
  const h = mail.html
  const at = (x) => { const i = h.indexOf(x); assert.ok(i >= 0, x); return i }
  const order = [
    'src="https://x/assets/email-logo.png" width="120"',
    '>ORDER CONFIRMED.</h1>',
    '>may 1, 2026</p>',
    '>Your order</p>',
    'alt="cover art: Midnight Coastline"',
    '>Midnight Coastline</p>',
    '>WAV + MP3 + Stems</p>',
    'alt="cover art: Harbor Lights"',
    '>Harbor Lights</p>',
    'alt="Download your files"',
    '>Payment</p>',
    '>Need help?</p>',
    'reply to this email and we’ll sort it out.',
    'src="https://x/assets/email-logo.png" width="96"',
    'class="social" href="https://www.instagram.com/koast"',
    '>koast.studio</a>',
  ]
  for (let i = 1; i < order.length; i++) assert.ok(at(order[i - 1]) < at(order[i]), `${order[i - 1]} before ${order[i]}`)
  // payment: only what the sale has (no discount or tax rows), the total last; one order total for two beats
  const pay = [...h.slice(at('>Payment</p>'), at('>Need help?</p>')).matchAll(/<div class="gd">([^<]+)<\/div>/g)].map((m) => m[1])
  assert.deepEqual(pay, ['subtotal', '$75.00', 'paid with', 'Forearm Tattoo', 'total paid', '$75.00'])
  assert.ok(!/discount|tax/i.test(h + mail.text))
  assert.ok(!h.slice(at('>Your order</p>'), at('alt="Download your files"')).includes('$75.00'), 'no per-beat price on a two-beat order')
  // text: same parts, same order
  const t = mail.text
  const ti = (x) => { const i = t.indexOf(x); assert.ok(i >= 0, x); return i }
  assert.ok(!h.includes('KST-480') && !mail.text.includes('KST-480'), 'no order number line in the email')
  assert.ok(h.includes('thanks jordan.') && mail.text.includes('thanks jordan.') && !/Jordan/.test(h + mail.text), 'the name is lowercase')
  const tOrder = ['ORDER CONFIRMED.\nmay 1, 2026\n\nthanks jordan.', 'YOUR ORDER\nMidnight Coastline\nWAV + MP3 + Stems\n\nHarbor Lights\nMP3\n', '\nDownload your files: https://x/d/T\n', 'PAYMENT\nsubtotal: $75.00\npaid with: Forearm Tattoo\ntotal paid: $75.00\n', 'NEED HELP?\nreply to this email', 'instagram: https://www.instagram.com/koast\n', 'koast · koast.studio']
  for (let i = 1; i < tOrder.length; i++) assert.ok(ti(tOrder[i - 1]) < ti(tOrder[i]), tOrder[i])
})

test('email payment rows follow the data: free, $0 + label, no amount, priced single beat', () => {
  const item = realItem('lease')
  const pay = (sale) => lib.deliveryEmail({ sale, items: [item], url: 'https://x/d/T', origin: 'https://x', fileCount: 1, fileCounts: { i_1: 1 }, contents: { i_1: ['mp3'] } }).text.split('PAYMENT\n')[1].split('\n\n')[0]
  assert.equal(pay({ ...realSale, payment_method: 'free', amount_cents: 0 }), 'total: free')
  assert.equal(pay({ ...realSale, payment_method: 'other', payment_label: 'Forearm Tattoo', amount_cents: 0 }), 'paid with: Forearm Tattoo')
  assert.equal(pay({ ...realSale, payment_method: 'zelle', amount_omitted: 1, amount_cents: 0 }), 'paid with: Zelle')
  assert.equal(pay({ ...realSale, payment_method: 'venmo', amount_cents: 0 }), 'subtotal: $0.00\npaid with: Venmo\ntotal paid: $0.00', 'an explicit $0 shows $0')
  assert.equal(pay({ ...realSale, payment_method: 'stripe', payment_label: '' }), 'subtotal: $75.00\npaid with: Stripe\ntotal paid: $75.00')
  const one = lib.deliveryEmail({ sale: { ...realSale, payment_method: 'stripe' }, items: [item], url: 'https://x/d/T', origin: 'https://x', fileCount: 1, fileCounts: { i_1: 1 }, contents: { i_1: ['mp3'] } })
  assert.ok(one.text.includes('YOUR ORDER\nMidnight Coastline\nMP3\n$75.00\n'), 'a single beat shows its price')
})

test('footers: the email and the download page link the landing page socials, same set, order and addresses', () => {
  const landing = lib.landingSocials({})
  assert.deepEqual(landing, lib.DEFAULTS.contact.socials.filter((s) => s.href).map((s) => ({ label: s.label.toLowerCase(), href: s.href })))
  assert.deepEqual(landing, SOC)
  // an admin edit flows through the same way the landing page reads it
  const edited = lib.landingSocials({ contact: { socials: [{ label: 'YouTube', href: 'https://www.youtube.com/@prodbykoast' }, { label: 'instagram', href: '' }] } })
  assert.deepEqual(edited, [{ label: 'youtube', href: 'https://www.youtube.com/@prodbykoast' }])
  const [items, files, counts] = shapes()['one beat with files']
  const mail = lib.deliveryEmail({ sale: realSale, items, url: 'https://x/d/T', origin: 'https://x', fileCount: 1, fileCounts: counts, socials: landing })
  const mailLinks = [...mail.html.matchAll(/<a class="social" href="([^"]+)"[^>]*><img src="([^"]+)"[^>]*alt="([^"]+)"/g)].map((m) => ({ href: m[1], src: m[2], alt: m[3] }))
  assert.deepEqual(mailLinks.map(({ alt, href }) => ({ label: alt, href })), landing)
  assert.deepEqual(mailLinks.map((l) => l.src), landing.map((s) => `https://x/assets/email-${s.label}.png`))
  assert.ok(landing.every((s) => mail.text.includes(`${s.label}: ${s.href}\n`)), 'plain text lists them too')
  const page = lib.downloadPage(realSale, items, files, 'T', {}, landing)
  const pageLinks = [...page.match(/<ul class="socials"[\s\S]*?<\/ul>/)[0].matchAll(/<a href="([^"]+)"[^>]*aria-label="([^"]+)"/g)].map((m) => ({ label: m[2], href: m[1] }))
  assert.deepEqual(pageLinks, landing)
  assert.ok(page.includes('<footer>') && page.indexOf('<ul class="socials"') > page.indexOf('<footer>'))
})

test('value price: on a $0 receipt a traded beat shows its value crossed out, then "$0 / trade"; never on a paid receipt; no value, no crossed-out line; payment untouched', () => {
  const a = { ...realItem('lease'), id: 'i_a', beat_title: 'Traded One', value_cents: 25000 }
  const b = { ...realItem('lease'), id: 'i_b', beat_title: 'Plain Two', value_cents: null }
  const trade = { ...realSale, payment_method: 'other', payment_label: 'Forearm Tattoo', amount_cents: 0 }
  const args = (items, sale = trade) => ({ sale, items, url: 'https://x/d/T', origin: 'https://x', fileCount: items.length, fileCounts: Object.fromEntries(items.map((i) => [i.id, 1])), contents: Object.fromEntries(items.map((i) => [i.id, ['mp3']])) })
  const m = lib.deliveryEmail(args([a, b]))
  // html: the value struck through, then "$0 / trade", on the traded beat only
  assert.ok(m.html.includes('<s style="text-decoration:line-through;">$250.00</s>&nbsp;&nbsp;$0 / trade</p>'), 'crossed-out value + $0 / trade')
  assert.equal((m.html.match(/<s\b/g) ?? []).length, 1, 'one crossed-out amount (the beat without a value has none)')
  const rowOf = (name) => m.html.slice(m.html.indexOf(`>${name}</p>`), m.html.indexOf('</table>', m.html.indexOf(`>${name}</p>`)))
  assert.ok(rowOf('Traded One').includes('$0 / trade') && !rowOf('Plain Two').includes('trade') && !rowOf('Plain Two').includes('<s'))
  // text: the same, said in words
  assert.ok(m.text.includes('YOUR ORDER\nTraded One\nMP3\n$250.00 value, $0 / trade\n\nPlain Two\nMP3\n\n'), m.text)
  // payment and charge: exactly as without a value price
  const none = lib.deliveryEmail(args([{ ...a, value_cents: null }, b]))
  const pay = (x) => x.text.split('PAYMENT\n')[1].split('\n\n')[0]
  assert.equal(pay(m), pay(none))
  assert.equal(pay(m), 'paid with: Forearm Tattoo')
  assert.ok(!/\$250/.test(m.html.slice(m.html.indexOf('>Payment</p>'))), 'the value is never in the payment rows')
  assert.equal(m.subject, none.subject)
  // a single priced beat keeps its normal price line without a value; with one, the trade line takes its place
  const priced = { ...realSale, payment_method: 'venmo', amount_cents: 0 }
  assert.ok(lib.deliveryEmail(args([b], priced)).text.includes('YOUR ORDER\nPlain Two\nMP3\n$0.00\n'))
  const one = lib.deliveryEmail(args([a], priced))
  assert.ok(one.text.includes('YOUR ORDER\nTraded One\nMP3\n$250.00 value, $0 / trade\n') && one.text.includes('PAYMENT\nsubtotal: $0.00\npaid with: Venmo\ntotal paid: $0.00\n'))
  // a paid receipt (total > $0) keeps its own price line: no crossed-out value, no "$0 / trade", same totals
  for (const paid of [{ ...realSale, payment_method: 'venmo', amount_cents: 7500 }, { ...realSale, payment_method: 'stripe', amount_cents: 7500 }, { ...realSale, payment_method: 'other', payment_label: 'Forearm Tattoo', amount_cents: 7500 }]) {
    const withValue = lib.deliveryEmail(args([a], paid))
    const without = lib.deliveryEmail(args([{ ...a, value_cents: null }], paid))
    assert.ok(!/<s[\s>]/.test(withValue.html) && !withValue.html.includes('trade') && !withValue.text.includes('trade') && !withValue.text.includes('value,') && !withValue.html.includes('$250'), paid.payment_method)
    assert.equal(withValue.html, without.html, `${paid.payment_method}: html identical to no value price`)
    assert.equal(withValue.text, without.text, `${paid.payment_method}: text identical to no value price`)
    assert.ok(withValue.text.includes('YOUR ORDER\nTraded One\nMP3\n$75.00\n') && withValue.text.includes('total paid: $75.00'))
  }
  const paidMulti = lib.deliveryEmail(args([a, b], { ...realSale, payment_method: 'zelle', amount_cents: 12000 }))
  assert.ok(!paidMulti.text.includes('trade') && !/<s[\s>]/.test(paidMulti.html) && paidMulti.text.includes('total paid: $120.00'))
  // every $0 shape still shows it: free, no amount, explicit $0 (above), $0 + label (above)
  for (const zero of [{ ...realSale, payment_method: 'free', amount_cents: 0 }, { ...realSale, payment_method: 'zelle', amount_cents: 0, amount_omitted: 1 }])
    assert.ok(lib.deliveryEmail(args([a], zero)).text.includes('$250.00 value, $0 / trade'), zero.payment_method)
  // blank / absent (older beats have no column at all) read as none
  for (const v of [null, undefined]) {
    const x = lib.deliveryEmail(args([{ ...a, value_cents: v }]))
    assert.ok(!/<s[\s>]/.test(x.html) && !x.text.includes('value,') && !x.text.includes('trade'), String(v))
  }
  // a zero value is still a stated value; commas for thousands
  assert.ok(lib.deliveryEmail(args([{ ...a, value_cents: 125000 }])).text.includes('$1,250.00 value, $0 / trade'))
  // the rest of the email keeps its rules: white text only, no order line, lowercase name, no licence words
  assert.ok(!m.html.includes('KST-480') && m.text.includes('thanks jordan.') && !/#a9a397|#858075/.test(m.html))
  // the download page shows no value price
  const page = lib.downloadPage(trade, [a, b], [], 'T', {}, [])
  assert.ok(!page.includes('$250') && !/trade/.test(page.replace(/<style[\s\S]*?<\/style>/, '')) && !page.includes('<s>'), 'not on the download page')
  // nor the license copy
  assert.ok(!lib.licenseText(trade, a, [a, b]).includes('250.00') && !lib.licenseText(trade, a, [a, b]).includes('trade'))
})

test('email text: every heading and line sits in the dk / gs / gd Gmail blend wrappers, surfaces painted, no gradient clip, and reads white on black normal and under simulated Gmail dark mode', async () => {
  const { chromium } = createRequire(import.meta.url)('playwright')
  const WHITE = [255, 255, 255]
  const a = { ...realItem('lease'), id: 'i_a', beat_title: 'Traded One', value_cents: 25000 }
  const b = { ...realItem('lease'), id: 'i_b', beat_title: 'Plain Two', value_cents: null }
  const sale = { ...realSale, payment_method: 'other', payment_label: 'Forearm Tattoo', amount_cents: 0 }
  const SOC = lib.landingSocials({})
  const mail = lib.deliveryEmail({ sale, items: [a, b], url: 'https://x/d/T', origin: 'https://x', fileCount: 2, fileCounts: { i_a: 1, i_b: 1 }, contents: { i_a: ['mp3'], i_b: ['wav'] }, socials: SOC })
  // markup: the blend layers, painted; the clip lock gone without a trace
  assert.equal(lib.GMAIL_BLEND_CSS, 'u + .body .gs{background:#000000;mix-blend-mode:screen}\nu + .body .gd{background:#000000;mix-blend-mode:difference}')
  assert.ok(mail.html.includes(lib.GMAIL_BLEND_CSS))
  assert.ok(!/background-clip|text-fill-color|class="tc"|\.tc\{|class="bl"|\.bl\{/.test(mail.html), 'no gradient-clip remnants')
  assert.equal(lib.TEXT_WHITE_CSS, undefined)
  assert.equal(lib.BUTTON_TEXT_CSS, undefined)
  const wrappers = mail.html.match(/<div class="dk" style="[^"]*"><div class="gs"><div class="gd">/g) ?? []
  assert.ok(wrappers.length >= 8, `dk/gs/gd wrappers: ${wrappers.length}`)
  for (const w of wrappers) assert.ok(w.includes('style="background-color:#000000 !important;background-image:linear-gradient(#000000,#000000) !important;color:#ffffff !important;"'), 'dk painted black (colour + gradient), white text')
  assert.equal((mail.html.match(/<div class="gs">/g) ?? []).length, wrappers.length, 'every gs inside a dk')

  const inv = (hex) => '#' + [1, 3, 5].map((i) => (255 - parseInt(hex.slice(i, i + 2), 16)).toString(16).padStart(2, '0')).join('')
  const invertDecls = (st) => st.replace(/(^|[;{])(\s*(?:color|background-color|background)\s*:\s*)(#[0-9a-fA-F]{6})\b/g, (_, x, y, c) => x + y + inv(c))
  // Gmail dark mode as this technique assumes it: flat colours are recoloured (inline and the style block's, the blend
  // layers' grounds included), background images are not; body after <u>. A simulation, not Gmail itself.
  const gmail = (html) => html
    .replace(/<link[^>]+>/, '')
    .replace(/<style>([\s\S]*?)<\/style>/, (_, css) => `<style>${invertDecls(css)}</style>`)
    .replace(/ style="([^"]*)"/g, (_, st) => ` style="${invertDecls(st)}"`)
    .replace(/ bgcolor="(#[0-9a-fA-F]{6})"/g, (_, c) => ` bgcolor="${inv(c)}"`)
    .replace(/<body ([^>]*)>/, '<body><u></u><div $1>')
    .replace('</body>', '</div></body>')
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 600, height: 1200 } })
    await page.route(/^https?:/, (r) => r.abort())
    // coverage: every visible text node is inside a .gd, except the button (an image) and the hidden preheader
    await page.setContent(mail.html.replace(/<link[^>]+>/, ''))
    const loose = await page.evaluate(() => {
      const out = []
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        if (!n.textContent.trim()) continue
        const el = n.parentElement
        if (el.closest('.dk > .gs > .gd') || el.closest('a.btn') || el.closest('[style*="display:none"]')) continue
        out.push(n.textContent.trim())
      }
      return out
    })
    assert.deepEqual(loose, [], 'text outside the blend wrappers')
    const texts = await page.evaluate(() => [...document.querySelectorAll('.gd')].map((x) => x.textContent.replace(/\s+/g, ' ').trim()))
    for (const t of ['ORDER CONFIRMED.', 'thanks jordan.', 'Your order', 'Traded One', '$250.00', '$0 / trade', 'Payment', 'paid with', 'Forearm Tattoo', 'Need help?', 'the link works for 1 year', 'koast.studio']) assert.ok(texts.some((x) => x.includes(t)), t)
    const colors = await page.evaluate(() => [...new Set([...document.querySelectorAll('.gd *')].filter((e) => e.textContent.trim()).map((e) => getComputedStyle(e).color))])
    assert.deepEqual(colors, ['rgb(255, 255, 255)'], 'white text everywhere')

    const ink = async (sel) => {
      const png = await page.locator(sel).first().screenshot()
      return page.evaluate(async (b64) => {
        const img = new Image()
        img.src = 'data:image/png;base64,' + b64
        await img.decode()
        const c = document.createElement('canvas')
        c.width = img.width; c.height = img.height
        const g = c.getContext('2d')
        g.drawImage(img, 0, 0)
        const d = g.getImageData(0, 0, c.width, c.height).data
        let best = [0, 0, 0], worst = [255, 255, 255]
        for (let i = 0; i < d.length; i += 4) {
          if (d[i] + d[i + 1] + d[i + 2] > best[0] + best[1] + best[2]) best = [d[i], d[i + 1], d[i + 2]]
          if (d[i] + d[i + 1] + d[i + 2] < worst[0] + worst[1] + worst[2]) worst = [d[i], d[i + 1], d[i + 2]]
        }
        return { best, worst }
      }, png.toString('base64'))
    }
    // white glyphs on a black ground: no box, no highlight behind the text
    const ok = ({ best, worst }) => best.every((v, i) => Math.abs(v - WHITE[i]) <= 6) && worst.every((v) => v <= 6)
    const targets = ['h1', 'p:has-text("thanks jordan")', 'p:has-text("Your order")', 'p:has-text("Traded One")', 's', 'td:has-text("Forearm Tattoo") >> nth=-1', 'p:has-text("reply to this email")', 'a:has-text("koast.studio")']
    for (const t of targets) assert.ok(ok(await ink(t)), `normal ${t}: ${JSON.stringify(await ink(t))}`)
    await page.setContent(gmail(mail.html))
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.gd')).mixBlendMode), 'difference', 'the Gmail-only layers apply in the simulation')
    for (const t of targets) {
      const px = await ink(t)
      assert.ok(ok(px), `gmail ${t}: ${JSON.stringify(px)} is not white on black`)
    }
    // the same simulation without the layers shows what they fix: the recoloured text goes dark on the black
    await page.setContent(gmail(mail.html.replace(lib.GMAIL_BLEND_CSS, '')))
    assert.ok(Math.max(...(await ink('h1')).best) < 40, 'control: recoloured white text goes dark')
    if (process.env.SALES_SHOTS) {
      await page.setContent(gmail(mail.html))
      await page.screenshot({ path: join(process.env.SALES_SHOTS, 'email-text-gmail-sim.png'), fullPage: true })
    }
  } finally {
    await browser.close()
  }
})

test('email has no frame: no border, outline or shadow around the card, and its edge shows no line, normal and under simulated Gmail', async () => {
  const { chromium } = createRequire(import.meta.url)('playwright')
  const mail = lib.deliveryEmail({ sale: realSale, items: [realItem('lease')], url: 'https://x/d/T', origin: 'https://x', fileCount: 1, socials: lib.landingSocials({}) })
  const card = mail.html.match(/<table [^>]*class="bg card"[^>]*>/)[0]
  assert.match(card, /border:0;/)
  assert.doesNotMatch(card, /border:1px|border-(left|right|top|bottom):/)
  const inv = (hex) => '#' + [1, 3, 5].map((i) => (255 - parseInt(hex.slice(i, i + 2), 16)).toString(16).padStart(2, '0')).join('')
  const gmail = (html) => html.replace(/<link[^>]+>/, '')
    .replace(/ style="([^"]*)"/g, (_, st) => ` style="${st.replace(/(^|;)(\s*(?:color|background-color|background|border)\s*:\s*(?:1px solid )?)(#[0-9a-fA-F]{6})\b/g, (m, x, y, c) => x + y + inv(c))}"`)
    .replace(/ bgcolor="(#[0-9a-fA-F]{6})"/g, (_, c) => ` bgcolor="${inv(c)}"`)
    .replace(/<body ([^>]*)>/, '<body><u></u><div $1>').replace('</body>', '</div></body>')
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 700, height: 900 } })
    await page.route(/^https?:/, (r) => r.abort())
    for (const [name, html] of [['normal', mail.html.replace(/<link[^>]+>/, '')], ['gmail', gmail(mail.html)]]) {
      await page.setContent(html)
      const box = await page.locator('table.card').boundingBox()
      const shot = await page.screenshot()
      // the card's left edge column and top edge row, 1px in from the corner radius: only black (card) or the page ink
      const px = await page.evaluate(async ({ b64, box }) => {
        const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode()
        const c = document.createElement('canvas'); c.width = img.width; c.height = img.height
        const g = c.getContext('2d'); g.drawImage(img, 0, 0)
        const at = (x, y) => [...g.getImageData(Math.round(x), Math.round(y), 1, 1).data.slice(0, 3)]
        const out = []
        for (let y = box.y + 24; y < Math.min(box.y + box.height - 24, img.height); y += 7) out.push(at(box.x, y), at(box.x + box.width - 1, y))
        for (let x = box.x + 24; x < box.x + box.width - 24; x += 7) out.push(at(x, box.y))
        return out
      }, { b64: shot.toString('base64'), box })
      const bad = px.filter((p) => Math.max(...p) > 0x0f)
      assert.deepEqual(bad.slice(0, 3), [], `${name}: a line on the card edge`)
    }
  } finally {
    await browser.close()
  }
})

test('KST-403 is protected by order number; no other sale is', () => {
  assert.ok(lib.PROTECTED_ORDERS.has('KST-403'))
  assert.equal(lib.isProtectedSale({ id: 's_a', order_no: 'KST-403' }), true)
  for (const order_no of ['KST-404', 'KST-430', 'kst-403', 'KST-4030', null]) assert.equal(lib.isProtectedSale({ id: 's_b', order_no }), false, String(order_no))
})

test('releaseSaleFiles: deletes unshared objects, keeps shared ones, aborts uploads, and keeps a row whose object could not be removed', async () => {
  const f = (id, r2_key, status = 'ready') => ({ id, r2_key, status, filename: `${id}.mp3`, upload_id: status === 'uploading' ? 'u1' : null })
  const files = [f('f1', 'sales/a/1.mp3'), f('f2', 'sales/a/2.mp3'), f('f3', 'sales/a/3.mp3', 'uploading'), f('f4', 'sales/a/4.mp3')]
  const deleted = [], dropped = [], aborted = []
  const r = await lib.releaseSaleFiles(files, {
    othersUsing: async (key) => (key === 'sales/a/2.mp3' ? 1 : 0),
    deleteObject: async (key) => {
      if (key === 'sales/a/4.mp3') throw new Error('r2 down')
      deleted.push(key)
    },
    abortUpload: async (x) => void aborted.push(x.id),
    dropRow: async (id) => void dropped.push(id),
  })
  assert.deepEqual(deleted, ['sales/a/1.mp3'], 'only the object no other sale uses')
  assert.deepEqual(aborted, ['f3'])
  assert.deepEqual(dropped.sort(), ['f1', 'f2', 'f3'], 'the failed file keeps its row')
  assert.deepEqual(r.removed.sort(), ['f1.mp3', 'f3.mp3'])
  assert.deepEqual(r.shared, ['f2.mp3'])
  assert.deepEqual(r.failed.map((x) => x.filename), ['f4.mp3'])
  assert.match(r.failed[0].error, /r2 down/)
})
