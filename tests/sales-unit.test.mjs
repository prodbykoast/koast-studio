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
buildSync({ stdin: { contents: "export * from './functions/_lib/sales'; export { emailButton, deliveryEmail, downloadPage, retentionNote, LICENSE_ONLY } from './functions/_lib/sales-render'; export { restateFee, fillTemplate } from './functions/_lib/licenses'", resolveDir: ROOT, loader: 'ts' }, bundle: true, platform: 'node', format: 'cjs', outfile: out, logLevel: 'silent' })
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

  const html = lib.emailButton('https://koast.studio/d/abc', 'download your files')
  const a = html.match(/<a class="btn" href="https:\/\/koast\.studio\/d\/abc" style="([^"]+)">download your files<\/a>/)?.[1]
  assert.ok(a, html)
  const style = Object.fromEntries(a.split(';').filter(Boolean).map((d) => d.split(/:(.*)/s).slice(0, 2).map((x) => x.trim())))
  assert.equal(style['background-color'], '#ffffff !important')
  assert.equal(style.color, '#060606 !important')
  assert.equal(style['border-radius'], '999px')
  assert.equal(style['font-family'], `'Inter Tight', ui-sans-serif, system-ui, -apple-system, 'Helvetica Neue', Arial, sans-serif`)
  assert.equal(style['font-size'], '15px')
  assert.equal(style['font-weight'], '600')
  assert.equal(style['line-height'], '15px', 'line-height 1 at 15px')
  assert.equal(style['letter-spacing'], 'normal')
  assert.equal(style['text-transform'], 'lowercase')
  assert.equal(style.padding, '15px 24px 16px', '0 1.5rem sides; 15 + 15 + 16 + 1px ring top and bottom = 48px tall')
  // the 1px white border is a locked white ring (table cell) with the same pill radius
  assert.match(html, /<td class="btn-ring" bgcolor="#ffffff" style="padding:1px;border-radius:999px;background-color:#ffffff !important;background-image:linear-gradient\(#ffffff,#ffffff\) !important;">/)
  assert.ok(html.startsWith('<table role="presentation"'), 'table-based')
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

test('license only: the page and the email mark the same beats with the same words', () => {
  const sale = { id: 's_' + '1'.repeat(24), order_no: 'KST-321', customer_name: 'Ann Lee', customer_email: 'ann@example.com', created_at: '2026-05-01T10:00:00Z', paid_at: '2026-05-01T10:00:00Z', payment_method: 'zelle', payment_label: '', amount_cents: 5000, amount_omitted: 0, currency: 'usd', license_terms: 'x', beat_title: 'One' }
  const item = (id, t) => ({ id, beat_title: t, beat_ref: null, license_name: 'Lease', license_type: 'lease', license_version: 1, license_terms: 'terms', custom_terms: '' })
  const a = item('i_a', 'One'), b = item('i_b', 'Two')
  const file = { id: 'f_' + 'a'.repeat(24), item_id: 'i_a', filename: 'one.mp3', kind: 'mp3', size: 2048 }
  assert.equal(lib.LICENSE_ONLY, 'license only')
  // mixed: beat Two has no files
  const page = lib.downloadPage(sale, [a, b], [file], 'TOKEN')
  assert.ok(page.includes('<h2>One</h2><span class="tier">Lease license</span>'))
  assert.ok(page.includes('<h2>Two</h2><span class="tier">Lease license · license only</span>'))
  assert.ok(page.includes('your files stay available here'))
  const mail = lib.deliveryEmail({ sale, items: [a, b], url: 'https://x/d/T', origin: 'https://x', fileCount: 1, fileCounts: { i_a: 1, i_b: 0 } })
  assert.ok(mail.text.includes('Beat: One · Lease\n') && mail.text.includes('Beat: Two · Lease · license only'))
  assert.ok(mail.text.includes('Two · Lease license · license only') && !mail.text.includes('One · Lease license · license only'))
  assert.ok(mail.html.includes('Lease license · license only'))
  assert.ok(mail.text.includes('your files stay available'))
  // all license-only: every beat marked, nothing says "files"
  const only = lib.downloadPage(sale, [a, b], [], 'TOKEN')
  assert.ok(only.includes('<h1>your licenses.</h1>') && (only.match(/· license only<\/span>/g) ?? []).length === 2)
  assert.ok(only.includes('your licenses stay available here') && !/your files/.test(only))
  const m2 = lib.deliveryEmail({ sale, items: [a], url: 'https://x/d/T', origin: 'https://x', fileCount: 0, fileCounts: { i_a: 0 } })
  assert.equal(m2.subject, '"One" · your license is ready')
  assert.ok(m2.text.includes('Item: One · Lease · license only') && m2.text.includes('download your license: https://x/d/T'))
  assert.ok(m2.text.includes(lib.retentionNote(true, false)) && !/your files/.test(m2.text + m2.html))
})
