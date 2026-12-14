// HTML + plain text for the delivery email and the customer download page (/d/<token>).
// Koast look: black ground, cream type, uppercase tracked labels, hairline rules. Layout follows a classic
// receipt email (logo, headline, one button, order table, details), written fresh for Koast.
import type { FileRow, SaleRow } from './sales'
import { longDate, METHOD_LABEL, money, orderNumber } from './sales'

const INK = '#060606'
const PANEL = '#0d0d0e'
const LINE = '#1f1f22'
const BONE = '#efe7d6'
const MUTE = '#a9a397'
const DIM = '#858075'
const FONT = `'Inter Tight', 'Helvetica Neue', Helvetica, Arial, sans-serif`

export const RETENTION_NOTE = 'your files stay available at this link for 1 year from purchase. after that, reply to this email and we’ll re-send them.'

export function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}
/** Verbatim multi-line text: escaped, line breaks kept. */
const verbatim = (s: string) => esc(s).replace(/\r\n/g, '\n').replace(/\n/g, '<br>')

export function size(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

const KIND_LABEL: Record<string, string> = { mp3: 'MP3', wav: 'WAV', stems: 'Stems', artwork: 'Artwork' }
export const kindLabel = (k: string) => KIND_LABEL[k] ?? 'File'

function paymentLine(s: SaleRow): string {
  if (s.payment_method === 'free') return 'Free'
  return METHOD_LABEL[s.payment_method] ?? 'Other'
}

function receiptRows(s: SaleRow): [string, string][] {
  return [
    ['Order', orderNumber(s.id)],
    ['Date', longDate(s.paid_at ?? s.created_at)],
    ['Artist', s.customer_name],
    ['Beat', s.beat_title],
    ['License', s.license_name],
    ['Payment', paymentLine(s)],
    ['Total', money(s.amount_cents, s.currency)],
  ]
}

/* ---------------- email ---------------- */

export function deliveryEmail({ sale, files, url, origin }: { sale: SaleRow; files: FileRow[]; url: string; origin: string }) {
  const order = orderNumber(sale.id)
  const subject = `your files for "${sale.beat_title}" · ${order}`
  const first = sale.customer_name.split(/\s+/)[0] || sale.customer_name
  const rows = receiptRows(sale)

  const label = (t: string) => `<p style="margin:0 0 12px;font-family:${FONT};font-size:11px;line-height:16px;letter-spacing:0.16em;text-transform:uppercase;font-weight:700;color:${MUTE};">${esc(t)}</p>`
  const rule = `<tr><td style="padding:0;border-top:1px solid ${LINE};font-size:0;line-height:0;">&nbsp;</td></tr>`

  const table = rows
    .map(
      ([k, v]) => `<tr>
        <td style="padding:10px 0;border-bottom:1px solid ${LINE};font-family:${FONT};font-size:11px;letter-spacing:0.14em;text-transform:uppercase;font-weight:700;color:${DIM};width:96px;vertical-align:top;">${esc(k)}</td>
        <td style="padding:10px 0;border-bottom:1px solid ${LINE};font-family:${FONT};font-size:15px;line-height:22px;color:${BONE};text-align:right;">${esc(v)}</td>
      </tr>`,
    )
    .join('')

  const fileList = files
    .map(
      (f) => `<tr>
        <td style="padding:8px 0;font-family:${FONT};font-size:14px;line-height:20px;color:${BONE};">${esc(f.filename)}</td>
        <td style="padding:8px 0;font-family:${FONT};font-size:12px;color:${DIM};text-align:right;white-space:nowrap;">${esc(kindLabel(f.kind))} · ${esc(size(f.size))}</td>
      </tr>`,
    )
    .join('')

  const custom = sale.custom_terms.trim()
    ? `<tr><td style="padding:28px 0 0;">${label('Custom terms')}<div style="font-family:${FONT};font-size:14px;line-height:22px;color:${BONE};white-space:pre-wrap;">${verbatim(sale.custom_terms)}</div></td></tr>`
    : ''

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<meta name="supported-color-schemes" content="dark">
<title>${esc(subject)}</title>
</head>
<body style="margin:0;padding:0;background:${INK};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${INK};">your files for ${esc(sale.beat_title)} are ready to download.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${INK};">
<tr><td align="center" style="padding:40px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
  <tr><td style="padding:0 0 32px;">
    <img src="${esc(origin)}/assets/koast.studio-logo.png" width="140" alt="koast" style="display:block;width:140px;height:auto;border:0;color:${BONE};font-family:${FONT};font-size:28px;font-weight:800;">
  </td></tr>
  <tr><td>${label(`Order ${order}`)}
    <h1 style="margin:0;font-family:${FONT};font-size:34px;line-height:38px;font-weight:800;letter-spacing:-0.02em;color:${BONE};">your files are ready.</h1>
    <p style="margin:16px 0 0;font-family:${FONT};font-size:16px;line-height:24px;color:${MUTE};">thanks ${esc(first)}. everything for “${esc(sale.beat_title)}” is one tap away, along with your ${esc(sale.license_name.toLowerCase())} license.</p>
  </td></tr>
  <tr><td style="padding:28px 0 8px;">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
      <td style="background:${BONE};border-radius:999px;">
        <a href="${esc(url)}" style="display:inline-block;padding:15px 28px;font-family:${FONT};font-size:13px;line-height:16px;letter-spacing:0.14em;text-transform:uppercase;font-weight:800;color:${INK};text-decoration:none;">download your files</a>
      </td>
    </tr></table>
  </td></tr>
  <tr><td style="padding:12px 0 32px;font-family:${FONT};font-size:12px;line-height:18px;color:${DIM};">${esc(RETENTION_NOTE)} this link is yours, keep it private.</td></tr>
  ${rule}
  <tr><td style="padding:28px 0 0;">${label('Receipt')}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${table}</table>
  </td></tr>
  ${files.length ? `<tr><td style="padding:28px 0 0;">${label('Files')}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${fileList}</table></td></tr>` : ''}
  <tr><td style="padding:32px 0 0;">${label('License')}
    <div style="background:${PANEL};border:1px solid ${LINE};border-radius:8px;padding:20px;font-family:${FONT};font-size:13px;line-height:21px;color:${BONE};white-space:pre-wrap;">${verbatim(sale.license_terms)}</div>
  </td></tr>
  ${custom}
  <tr><td style="padding:40px 0 0;">
    <p style="margin:0;font-family:${FONT};font-size:13px;line-height:20px;color:${MUTE};">questions or trouble downloading? reply to this email.</p>
    <p style="margin:20px 0 0;font-family:${FONT};font-size:11px;letter-spacing:0.16em;text-transform:uppercase;font-weight:700;color:${DIM};">koast · <a href="${esc(origin)}" style="color:${DIM};text-decoration:none;">koast.studio</a></p>
  </td></tr>
</table>
</td></tr>
</table>
</body>
</html>`

  const text = [
    `your files are ready. (order ${order})`,
    '',
    `thanks ${first}. everything for "${sale.beat_title}" is ready, along with your ${sale.license_name.toLowerCase()} license.`,
    '',
    `download your files: ${url}`,
    '',
    `${RETENTION_NOTE} this link is yours, keep it private.`,
    '',
    'RECEIPT',
    ...rows.map(([k, v]) => `${k}: ${v}`),
    '',
    ...(files.length ? ['FILES', ...files.map((f) => `- ${f.filename} (${kindLabel(f.kind)}, ${size(f.size)})`), ''] : []),
    'LICENSE',
    sale.license_terms,
    ...(sale.custom_terms.trim() ? ['', 'CUSTOM TERMS', sale.custom_terms] : []),
    '',
    'questions or trouble downloading? reply to this email.',
    'koast · koast.studio',
  ].join('\n')

  return { subject, html, text }
}

/* ---------------- download page ---------------- */

const PAGE_CSS = `
:root{color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;background:${INK};color:${BONE};font-family:${FONT};-webkit-font-smoothing:antialiased;line-height:1.5}
main{max-width:640px;margin:0 auto;padding:max(40px,env(safe-area-inset-top)) 20px 64px}
.logo{display:block;width:120px;height:auto;margin-bottom:40px}
.label{margin:0 0 12px;font-size:11px;letter-spacing:.16em;text-transform:uppercase;font-weight:700;color:${MUTE}}
h1{margin:0;font-size:clamp(30px,6vw,44px);line-height:1.05;font-weight:800;letter-spacing:-.02em}
.lede{margin:14px 0 0;color:${MUTE};font-size:16px}
section{margin-top:40px;border-top:1px solid ${LINE};padding-top:28px}
table{width:100%;border-collapse:collapse}
td{padding:10px 0;border-bottom:1px solid ${LINE};vertical-align:top}
td.k{font-size:11px;letter-spacing:.14em;text-transform:uppercase;font-weight:700;color:${DIM};width:110px}
td.v{text-align:right;font-size:15px}
ul{list-style:none;margin:0;padding:0}
li{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding:14px 0;border-bottom:1px solid ${LINE}}
.name{min-width:0;overflow-wrap:anywhere}
.meta{display:block;font-size:12px;color:${DIM};margin-top:2px}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 22px;border-radius:999px;background:${BONE};color:${INK};text-decoration:none;font-size:12px;letter-spacing:.14em;text-transform:uppercase;font-weight:800}
.btn:focus-visible{outline:2px solid ${BONE};outline-offset:3px}
.terms{background:${PANEL};border:1px solid ${LINE};border-radius:8px;padding:20px;font-size:13px;line-height:1.65;white-space:pre-wrap;overflow-wrap:anywhere}
.note{font-size:12px;color:${DIM};margin-top:14px}
footer{margin-top:48px;font-size:11px;letter-spacing:.16em;text-transform:uppercase;font-weight:700;color:${DIM}}
footer a{color:${DIM};text-decoration:none}
`

function page(title: string, body: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<title>${esc(title)}</title>
<link rel="icon" href="/favicon.ico">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter+Tight:wght@400..800&display=swap" rel="stylesheet">
<style>${PAGE_CSS}</style>
</head>
<body><main>
<a href="/" aria-label="koast.studio"><img class="logo" src="/assets/koast.studio-logo.png" alt="koast"></a>
${body}
<footer>koast · <a href="/">koast.studio</a></footer>
</main></body>
</html>`
}

export function downloadPage(sale: SaleRow, files: FileRow[], token: string): string {
  const order = orderNumber(sale.id)
  const rows = receiptRows(sale)
    .map(([k, v]) => `<tr><td class="k">${esc(k)}</td><td class="v">${esc(v)}</td></tr>`)
    .join('')
  const list = files.length
    ? `<ul>${files
        .map(
          (f) => `<li><span class="name">${esc(f.filename)}<span class="meta">${esc(kindLabel(f.kind))} · ${esc(size(f.size))}</span></span><a class="btn" href="/d/${token}/${esc(f.id)}" download aria-label="download ${esc(f.filename)}">download</a></li>`,
        )
        .join('')}</ul>`
    : '<p class="lede">no files on this order yet. reply to your receipt email and we’ll sort it out.</p>'
  const custom = sale.custom_terms.trim() ? `<section><p class="label">Custom terms</p><div class="terms">${esc(sale.custom_terms)}</div></section>` : ''
  return page(
    `${sale.beat_title} · ${order}`,
    `<p class="label">Order ${esc(order)}</p>
<h1>your files.</h1>
<p class="lede">“${esc(sale.beat_title)}” · ${esc(sale.license_name)} license</p>
<section aria-label="files"><p class="label">Files</p>${list}<p class="note">${esc(RETENTION_NOTE.replace('at this link', 'here').replace('reply to this email', 'reply to your receipt email'))} keep this link private.</p></section>
<section aria-label="receipt"><p class="label">Receipt</p><table>${rows}</table></section>
<section aria-label="license"><p class="label">License</p><div class="terms">${esc(sale.license_terms)}</div></section>
${custom}`,
  )
}

export function inactivePage(): string {
  return page(
    'link not active · koast',
    `<p class="label">Download</p>
<h1>this link isn’t active.</h1>
<p class="lede">it may have been replaced with a newer one, or the order isn’t complete yet. check your latest email from koast, or reply to it and we’ll help.</p>`,
  )
}

export function unavailablePage(): string {
  return page('downloads unavailable · koast', `<p class="label">Download</p><h1>downloads are offline right now.</h1><p class="lede">try again in a little while.</p>`)
}
