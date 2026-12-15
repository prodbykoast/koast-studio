// HTML + plain text for the delivery email, the customer download page (/d/<token>) and the license files
// (/d/<token>/license[-n].txt|pdf). Koast look: true black, cream type (the email: white), small tracked labels, hairlines, lots of
// air. No cards or panels. A sale can carry several beats; each one shows its own license.
import { textPdf, type PdfImage, type PdfLine } from './pdf'
import { LOGO } from './license-logo'
import { markSvg } from '../../src/components/social-marks'
import type { FileRow, ItemRow, SaleRow } from './sales'
import { feeText, hasAmount, longDate, methodLabel, money, orderFor, otherLabel, paidText } from './sales'

const BLACK = '#000000'
const INK = '#060606'
const LINE = '#1f1f22'
const BONE = '#efe7d6'
const MUTE = '#a9a397'
const DIM = '#858075'
const FONT = `'Inter Tight', 'Helvetica Neue', Helvetica, Arial, sans-serif`
const WHITE = '#ffffff'
const INK3 = '#0d0d0e' // the site's --color-ink-3: the page around the email card
// the site's font stack (src/index.css --font-sans), used for the button so it matches .btn-solid exactly
const SITE_FONT = `'Inter Tight', ui-sans-serif, system-ui, -apple-system, 'Helvetica Neue', Arial, sans-serif`
const FONT_CSS = 'https://fonts.googleapis.com/css2?family=Inter+Tight:wght@400..800&display=swap'

/** How custom terms relate to the license (matches the license copy: "If the custom terms below differ from this license, the custom terms win.") */
export const CUSTOM_NOTE = 'these add to the terms above. where they differ, these apply.'
/** The same, sentence case, for the license documents. */
export const CUSTOM_NOTE_DOC = 'These add to the license above. Where they differ, these apply.'

/** How long the link works, for the email and the page (the same words whatever was sent). */
export const RETENTION_NOTE = 'the link works for 1 year from purchase. after that, reply and we’ll re-send it. keep it private.'
/** @deprecated kept for callers: the note no longer depends on what was sent. */
export function retentionNote(_licOnly?: boolean, _many?: boolean): string {
  void _licOnly
  void _many
  return RETENTION_NOTE
}
/** Marks a beat that went out with no files in a sale where other beats have files: the same words on the page and in the email. */
export const NO_FILES = 'no files'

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

/** "$50.00 · Zelle", "Free", "Forearm Tattoo", "$0.00 · Venmo", or null (no amount stated: leave the line out). See paidText. */
export const paidLine = (s: SaleRow): string | null => paidText(s)

/** Path of an item's license file, relative to the download link: license.txt, license-2.pdf, ... */
export const licensePath = (index: number, ext: 'txt' | 'pdf') => `license${index === 0 ? '' : `-${index + 1}`}.${ext}`
/** The short address of the same file (/d/<token>/pdf, /txt, /pdf-2 ...): what the email and the download page link to. */
export const formatPath = (index: number, ext: 'txt' | 'pdf') => `${ext}${index === 0 ? '' : `-${index + 1}`}`

/* ---------------- license files ---------------- */

const slug = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'beat'

export function licenseFilename(sale: SaleRow, item: ItemRow, ext: 'txt' | 'pdf'): string {
  return `koast-license-${orderFor(sale)}-${slug(item.beat_title)}.${ext}`
}

/** Who grants the license, as every license document names it: exactly "Koast". */
export const LICENSOR = 'Koast'

/**
 * The details table at the top of each license (.txt and .pdf): order, date, licensor, licensee, the beat(s), the
 * license and the fee. A multi-beat order lists every beat on its own row and marks the one this license covers. The
 * fee follows the amount rules (feeText): a real amount, the Other label ("Forearm Tattoo"), "Free" for the free
 * method; with no amount and no label the row is left out (never an invented $0 or "free").
 */
export function licenseTable(sale: SaleRow, item: ItemRow, items: ItemRow[]): [string, string][] {
  const beat = (it: ItemRow) => `${it.beat_title}${it.beat_ref ? ` (${it.beat_ref})` : ''}`
  const many = items.length > 1
  const fee = feeText(sale, Math.max(1, items.length))
  return [
    ['Order', orderFor(sale)],
    ['Date', longDate(sale.paid_at ?? sale.created_at)],
    ['Licensor', LICENSOR],
    ['Licensee', `${sale.customer_name} (${sale.customer_email})`],
    ...(many
      ? items.map((it, i): [string, string] => [`Beat ${i + 1} of ${items.length}`, `${beat(it)} · ${it.license_name}${it.id === item.id ? ' (this license)' : ''}`])
      : [['Beat', beat(item)] as [string, string]]),
    ...(fee ? [['Fee', fee === 'free' ? 'Free' : fee] as [string, string]] : []),
    // the license by name only: its template version stays internal (stored on the sale, never shown)
    ['License', item.license_name],
  ]
}

/**
 * The license copy for the documents, without the opening the details table already states: the all-caps title line
 * ("UNLIMITED LICENSE (NON-EXCLUSIVE, WITH STEMS)", returned as `title` and shown as the heading instead) and the
 * "Order … dated …. / Licensor: …. Licensee: …. / Beat: "…". Fee: …." lines. Those lines are dropped only when every
 * fact in them matches the table exactly; otherwise they stay. Everything after them is kept word for word.
 */
export function licenseCopy(sale: SaleRow, item: ItemRow, items: ItemRow[]): { title: string | null; body: string; condensed: boolean } {
  const lines = item.license_terms.replace(/\r\n/g, '\n').split('\n')
  let i = 0
  while (i < lines.length && !lines[i].trim()) i++
  const first = (lines[i] ?? '').trim()
  const title = first && /[A-Z]/.test(first) && !/[a-z]/.test(first) && first.length <= 90 ? first : null
  if (title) i++
  let j = i
  while (j < lines.length && !lines[j].trim()) j++
  let k = j
  while (k < lines.length && lines[k].trim()) k++
  const facts = lines.slice(j, k).map((l) => l.trim())
  const table = new Map(licenseTable(sale, item, items))
  const m = [facts[0]?.match(/^Order (\S+), dated (.+)\.$/), facts[1]?.match(/^Licensor: (.+?)\. Licensee: (.+)\.$/), facts[2]?.match(/^Beat: "(.*)"\.(?: Fee: (.+)\.)?$/)]
  const same = (a: string | undefined, b: string | undefined) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase()
  const matches =
    facts.length === 3 &&
    !!m[0] && !!m[1] && !!m[2] &&
    same(m[0][1], table.get('Order')) &&
    same(m[0][2], table.get('Date')) &&
    same(m[1][1], table.get('Licensor')) &&
    same(m[1][2], sale.customer_name) &&
    same(m[2][1], item.beat_title) &&
    same(m[2][2], table.get('Fee'))
  let start = matches ? k : i
  while (start < lines.length && !lines[start].trim()) start++
  return { title, body: lines.slice(start).join('\n').replace(/\s+$/, ''), condensed: matches }
}

/** "UNLIMITED LICENSE (NON-EXCLUSIVE, WITH STEMS)" -> "non-exclusive, with stems" (the summary's qualifier), or ''. */
const qualifier = (title: string | null) => (title?.match(/\(([^()]+)\)\s*$/)?.[1] ?? '').toLowerCase()

/** Wrap one paragraph at `width` columns on spaces (a word longer than the line stays whole), keeping its indent. */
function wrapCols(line: string, width: number): string[] {
  if (line.length <= width) return [line]
  const indent = line.match(/^\s*/)![0]
  const words = line.trim().split(/ +/)
  const out: string[] = []
  let cur = indent
  for (const w of words) {
    if (cur.trim() && (cur + ' ' + w).length > width) {
      out.push(cur)
      cur = indent + w
    } else cur = cur.trim() ? `${cur} ${w}` : indent + w
  }
  out.push(cur)
  return out
}
const TXT_WIDTH = 72
const wrapText = (t: string) => t.replace(/\r\n/g, '\n').split('\n').flatMap((l) => wrapCols(l, TXT_WIDTH)).join('\n')

/** The license as a plain text file: the koast wordmark, the details one field per line (no columns), then the license copy. */
export function licenseText(sale: SaleRow, item: ItemRow, items: ItemRow[]): string {
  const rows = licenseTable(sale, item, items).flatMap(([k, v]) => wrapCols(`${k}: ${v}`, TXT_WIDTH))
  const copy = licenseCopy(sale, item, items)
  return [
    'koast',
    '='.repeat(TXT_WIDTH),
    copy.title ?? `${item.license_name.toUpperCase()} LICENSE`,
    '',
    ...rows,
    '',
    '-'.repeat(TXT_WIDTH),
    '',
    wrapText(copy.body),
    ...(item.custom_terms.trim() ? ['', '-'.repeat(TXT_WIDTH), '', 'CUSTOM TERMS', `(${CUSTOM_NOTE_DOC})`, '', wrapText(item.custom_terms)] : []),
    '',
  ].join('\n')
}

let logoBytes: Uint8Array | null = null
function logo(): PdfImage {
  if (!logoBytes) logoBytes = Uint8Array.from(atob(LOGO.data), (c) => c.charCodeAt(0))
  return { width: LOGO.width, height: LOGO.height, data: logoBytes, drawWidth: 96 }
}

/** The license as a PDF: the koast logo on top of page 1, the heading, the details table, the license copy, then the custom terms. */
export function licensePdf(sale: SaleRow, item: ItemRow, items: ItemRow[]): Uint8Array {
  const table = licenseTable(sale, item, items)
  // one page: the heading is the license's own title line, the facts live in the table only (licenseCopy), and the
  // spacing is tight but readable (9pt text, half-height paragraph breaks)
  const copy = licenseCopy(sale, item, items)
  const lines: PdfLine[] = [
    { text: copy.title ?? `${item.license_name.toUpperCase()} LICENSE`, bold: true, size: 8.5, gap: 14, color: 'dim' },
    { text: item.beat_title, bold: true, size: 18, gap: 4 },
    { rule: true, gap: 10 },
    // order, date, licensor, licensee, beat, fee (then the license name): one field per row, stacked, no columns
    ...table.map(([k, v]): PdfLine => ({ row: [k, v], size: 9, pad: 3, stack: true })),
    { rule: true, gap: 4 },
    { text: copy.body, size: 9, gap: 12 },
  ]
  if (item.custom_terms.trim()) {
    lines.push(
      { text: 'CUSTOM TERMS', bold: true, size: 8.5, gap: 14, color: 'dim', keep: 3 },
      { text: CUSTOM_NOTE_DOC, size: 8, gap: 1, color: 'dim' },
      { text: item.custom_terms.replace(/\r\n/g, '\n'), size: 9, gap: 3 },
    )
  }
  return textPdf(lines, { title: `${item.license_name} license · ${item.beat_title} · ${orderFor(sale)}`, footer: `koast.studio · ${orderFor(sale)}`, logo: logo() })
}

/* ---------------- email ---------------- */

/**
 * The site's primary button (.btn-solid in src/index.css) as email markup: white pill, #060606 text, Inter Tight 600
 * at 15px, line-height 1, 24px side padding, 48px tall (16 + 15 + 17), lowercase unless keepCase, normal letter-spacing.
 *
 * Bulletproof: the white fill and the radius are on the link itself and nothing behind it is white or grey. The cell
 * and table around it are the card's black (gradient-locked like the rest), so no client can show a square cell
 * background behind the pill's round corners: that square was the grey box Gmail showed (it drops or inverts a
 * cell's radius and background differently from the link's). Outlook desktop (Word engine, no radius or padding on
 * links) gets a VML roundrect instead, in an `[if mso]` block; every other client gets the link.
 *
 * Dark mode, the link:
 *  - the white fill is a background-image gradient as well as a colour; Gmail's inversion rewrites colours but never
 *    images, so the pill stays white (the "gradient lock");
 *  - the label is an image (BUTTON_LABELS, drawn by scripts/make-email-button.mjs): the site type in #060606 on opaque
 *    white, 2x, shown at its 1x size in a 20px box (14 + 20 + 14 = 48px tall). Gmail recolors live text, never an
 *    image, and there is no span or blend layer to paint a box around it. The alt text is the label, set in the same
 *    type and dark ink for clients that block images. A label with no image falls back to live text.
 *    No tap highlight either (-webkit-tap-highlight-color: transparent).
 */
/** Button labels drawn as images (scripts/make-email-button.mjs): file under /assets and its 1x width; 20px tall. */
export const BUTTON_LABELS: Record<string, { file: string; w: number }> = {
  'Download your files': { file: 'email-btn-download-your-files.png', w: 133 },
}

export function emailButton(href: string, text: string, opt: { keepCase?: boolean; margin?: string; full?: boolean; width?: number; origin?: string } = {}): string {
  const white = `background-color:${WHITE} !important;background-image:linear-gradient(${WHITE},${WHITE}) !important;`
  const black = `background-color:${BLACK} !important;background-image:linear-gradient(${BLACK},${BLACK}) !important;`
  const label = opt.keepCase ? text : text.toLowerCase()
  const display = opt.full ? 'display:block;text-align:center;' : 'display:inline-block;'
  const img = opt.origin && opt.keepCase ? BUTTON_LABELS[text] : undefined
  const pad = img ? '14px 24px' : '16px 24px 17px'
  const labelHtml = img
    ? `<img src="${esc(opt.origin!)}/assets/${img.file}" width="${img.w}" height="20" alt="${esc(text)}" style="display:${opt.full ? 'block;margin:0 auto' : 'inline-block;vertical-align:top'};width:${img.w}px;height:20px;border:0;font-family:${SITE_FONT};font-size:15px;font-weight:600;line-height:20px;color:${INK} !important;">`
    : esc(text)
  const link = `<a class="btn" href="${esc(href)}" style="${display}${white}border-radius:999px;padding:${pad};font-family:${SITE_FONT};font-size:15px;font-weight:600;line-height:15px;letter-spacing:normal;text-transform:${opt.keepCase ? 'none' : 'lowercase'};white-space:nowrap;color:${INK} !important;text-decoration:none;-webkit-tap-highlight-color:transparent;">${labelHtml}</a>`
  const vmlWidth = opt.width ?? (opt.full ? 520 : Math.round(label.length * 9 + 48))
  const vml = `<!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${esc(href)}" style="height:48px;v-text-anchor:middle;width:${vmlWidth}px;" arcsize="50%" stroke="f" fillcolor="${WHITE}"><w:anchorlock/><center style="color:${INK};font-family:Arial,sans-serif;font-size:15px;font-weight:bold;">${esc(label)}</center></v:roundrect><![endif]-->`
  return `<table role="presentation" ${opt.full ? 'width="100%" ' : ''}bgcolor="${BLACK}" cellpadding="0" cellspacing="0" border="0" style="margin:${opt.margin ?? '28px 0 0'};${black}"><tr>
<td class="btn-cell" bgcolor="${BLACK}" style="padding:0;${black}">${vml}<!--[if !mso]><!-->${link}<!--<![endif]--></td>
</tr></table>`
}

/**
 * Gmail-only blend layers for the email text (see deliveryEmail, layer 5). Each block of text is wrapped
 * .dk > .gs > .gd: .dk is painted black inline (colour + gradient) with white text; .gs (screen) and .gd (difference)
 * are painted black here. With no inversion both layers are black and change nothing. When Gmail's dark mode
 * recolors, it flips the inverted text and the layers' grounds together, and difference against the flipped ground
 * undoes the text's flip, screen lays the result back on the black: white on black.
 */
export const GMAIL_BLEND_CSS = `u + .body .gs{background:${BLACK};mix-blend-mode:screen}
u + .body .gd{background:${BLACK};mix-blend-mode:difference}`

/** What each kind of delivered file is called on the item line ("MP3 + Stems"). */
export function contentsLine(kinds: string[]): string {
  const rank = (k: string) => {
    const i = ['wav', 'mp3', 'stems'].indexOf(k)
    return i < 0 ? 99 : i
  }
  return [...new Set(kinds.filter((k) => k !== 'artwork'))].sort((a, b) => rank(a) - rank(b)).map(kindLabel).join(' + ')
}

/**
 * The order confirmation sent when a sale is paid (or resent). Laid out like a store receipt, top to bottom: logo,
 * "ORDER CONFIRMED." with the order number and date, each item (cover art, title, what's in it, price), the one
 * button ("Download your files", to the token download page), payment, help, footer (logo, socials, site line).
 * It never mentions the license: the license, its terms and its pdf / txt live on the download page only.
 *
 * fileCount: deliverable files (artwork excluded). fileCounts: beat id -> its deliverable file count.
 * contents: beat id -> the kinds of its deliverable files (mp3 / wav / stems). covers: beat id -> absolute cover image
 * address (scoped, image only). socials: the landing page's social links (functions/_lib/socials.ts).
 */
export function deliveryEmail({ sale, items, url, origin, fileCount, fileCounts, contents = {}, covers = {}, socials = [] }: { sale: SaleRow; items: ItemRow[]; url: string; origin: string; fileCount?: number; fileCounts?: Record<string, number>; contents?: Record<string, string[]>; covers?: Record<string, string>; socials?: { label: string; href: string }[] }) {
  const many = items.length > 1
  // the buyer's first name, lowercase like the rest of the voice (display only; the stored name is untouched)
  const first = (sale.customer_name.split(/\s+/)[0] || sale.customer_name).toLowerCase()
  // headers stay ALL CAPS; sentence labels (the date, the payment labels, "free") are all lowercase
  const date = longDate(sale.paid_at ?? sale.created_at).toLowerCase()
  const noFiles = fileCount === 0
  const bare = (it: ItemRow) => noFiles || (fileCounts ? (fileCounts[it.id] ?? 0) === 0 : false)
  // the item's second line: what's in it ("MP3 + Stems"); a beat without files in a sale that has some says so
  const what = (it: ItemRow): string => {
    if (bare(it)) return noFiles ? '' : NO_FILES
    const c = contentsLine(contents[it.id] ?? [])
    if (c) return c
    const n = fileCounts?.[it.id]
    return n ? `${n} file${n === 1 ? '' : 's'}` : ''
  }
  const subject = 'Your files are ready'
  const cta = 'Download your files'
  const intro = noFiles ? `thanks ${first}. everything for your order is on your download page.` : `thanks ${first}. your files are ready to download.`
  const retention = RETENTION_NOTE

  // payment: only what the sale actually has. One amount (the order total), how it was paid, or an Other label in its
  // place; no discount or tax rows (a sale has neither)
  // an explicit $0 keeps its $0.00 (paidText's rule); a $0 traded for a labelled Other shows the label alone
  const priced = sale.payment_method !== 'free' && (hasAmount(sale) || (!sale.amount_omitted && !otherLabel(sale)))
  const amount = money(sale.amount_cents, sale.currency)
  const payment: [string, string][] =
    sale.payment_method === 'free'
      ? [['total', 'free']]
      : priced
        ? [['subtotal', amount], ['paid with', methodLabel(sale)], ['total paid', amount]]
        : [['paid with', methodLabel(sale)]]
  const itemPrice = !many && priced ? amount : !many && sale.payment_method === 'free' ? 'free' : ''
  // a beat with a value price on a $0 receipt (a trade: free, an explicit $0, a $0 + Other label, or no amount): its
  // value crossed out, then "$0 / trade". On a paid receipt (total > $0) the stored value is kept but not shown: "$0 /
  // trade" next to a paid total would be false. Display only: the payment rows and the amount charged are the sale's
  // own, untouched. No value price, no crossed-out line.
  const TRADE = '$0 / trade'
  const zeroTotal = !hasAmount(sale)
  const valueOf = (it: ItemRow) => (zeroTotal && typeof it.value_cents === 'number' && it.value_cents >= 0 ? money(it.value_cents, sale.currency) : null)
  const priceHtml = (it: ItemRow) => {
    const v = valueOf(it)
    if (v) return `<p class="mu" style="margin:4px 0 0;${t(14, WHITE, 'line-height:20px;')}"><s style="text-decoration:line-through;">${esc(v)}</s>&nbsp;&nbsp;${esc(TRADE)}</p>`
    return itemPrice ? `<p class="mu" style="margin:4px 0 0;${t(14, WHITE, 'line-height:20px;')}">${esc(itemPrice)}</p>` : ''
  }
  const priceText = (it: ItemRow) => {
    const v = valueOf(it)
    return v ? `${v} value, ${TRADE}` : itemPrice
  }

  // Dark mode defenses, in layers, because no single one holds in every client (Gmail iOS fully inverts flat colors
  // and ignores color-scheme):
  //  1. color-scheme "dark only" metas + :root, a prefers-color-scheme block and Outlook.com's [data-ogsc]/[data-ogsb]
  //     hooks re-asserting the colors (clients that honor them leave the email alone).
  //  2. bgcolor on html, body and every wrapper table / row / cell (black card on a near-black page).
  //  3. inline color / background-color with !important on every element (head styles get stripped in places).
  //  4. a linear-gradient background-image next to each solid ground: inverting clients flip flat colors but leave
  //     background images, so the grounds stay dark. The solid color is the fallback where gradients are dropped.
  //  5. Gmail recolors text in dark mode. Every block of text sits in the dk / gs / gd blend wrappers: .dk painted
  //     black (bgcolor-style inline colour + gradient) with white text, then .gs (screen) and .gd (difference), painted
  //     black in GMAIL_BLEND_CSS under the Gmail-only selector "u + .body". When Gmail inverts, difference against the
  //     inverted layer undoes the inversion; with no inversion the black layers change nothing. Other clients never
  //     match "u + .body": they see plain white text on black. All text sits on the black card.
  //  6. the logo and social icons are white with their black background baked in (opaque PNGs).
  //  7. the button (emailButton) is a gradient-locked white link on a black cell; its label is an image (dark on
  //     opaque white), so Gmail can't recolor it or paint anything around it.
  const lock = (c: string) => `background-color:${c} !important;background-image:linear-gradient(${c},${c}) !important;`
  const cell = (pad: string, extra = '') => `bgcolor="${BLACK}" style="padding:${pad};${lock(BLACK)}${extra}"`
  const t = (size: number, color: string, extra = '') => `font-family:${FONT};font-size:${size}px;color:${color} !important;${extra}`
  const ink = (s: string) => `<div class="dk" style="${lock(BLACK)}color:${WHITE} !important;"><div class="gs"><div class="gd">${s}</div></div></div>`
  const table = (inner: string, extra = '') => `<table role="presentation" class="bg" width="100%" bgcolor="${BLACK}" cellpadding="0" cellspacing="0" border="0" style="${lock(BLACK)}${extra}">${inner}</table>`
  const rule = (c = LINE) => `<tr><td height="1" bgcolor="${c}" style="height:1px;font-size:1px;line-height:1px;${lock(c)}">&nbsp;</td></tr>`
  const eyebrow = (s: string, extra = '') => `<p class="dm" style="margin:0;${t(11, WHITE, `line-height:16px;letter-spacing:0.16em;text-transform:uppercase;font-weight:600;${extra}`)}">${esc(s)}</p>`
  const section = (pad: string, body: string, cls = 'cpad') => `<tr><td class="${cls}" ${cell(pad)}>${body}</td></tr>`
  // email-logo.png carries its own black margin (27px of 240, so 13.5px at 120 wide, 10.8px at 96): its row is padded
  // that much less so the letters line up with the text edge (.lg1 / .lg2 do the same at phone width)
  const kv = (rows: [string, string][], strongLast = false) =>
    table(
      rows
        .map(([k, v], i) => {
          const strong = strongLast && i === rows.length - 1 && rows.length > 1
          const top = i ? (strong ? 14 : 10) : 0
          const border = strong ? `border-top:1px solid ${WHITE};` : ''
          return `<tr>
<td valign="top" class="${strong ? 'tx' : 'mu'}" bgcolor="${BLACK}" style="padding:${top}px 16px 0 0;${border}${lock(BLACK)}${t(strong ? 15 : 14, WHITE, `line-height:22px;white-space:nowrap;${strong ? 'font-weight:700;' : ''}`)}">${ink(esc(k))}</td>
<td valign="top" align="right" class="tx" bgcolor="${BLACK}" style="padding:${top}px 0 0;${border}${lock(BLACK)}${t(strong ? 15 : 14, WHITE, `line-height:22px;text-align:right;${strong ? 'font-weight:700;' : ''}`)}">${ink(esc(v))}</td>
</tr>`
        })
        .join(''),
    )

  // one item: cover art (fixed size, alt text, outside the blend layers so it is never inverted), then the words. With
  // images blocked the tile keeps its shape and the title is still real text beside it.
  const itemRow = (it: ItemRow, i: number) => {
    const cover = covers[it.id]
    const sub = what(it)
    const words = ink(`${eyebrow('Beat')}
<p class="tx" style="margin:6px 0 0;${t(20, WHITE, 'line-height:26px;font-weight:700;letter-spacing:-0.01em;')}">${esc(it.beat_title)}</p>
${sub ? `<p class="mu" style="margin:4px 0 0;${t(14, WHITE, 'line-height:20px;')}">${esc(sub)}</p>` : ''}
${priceHtml(it)}`)
    const art = cover
      ? `<td width="104" valign="middle" bgcolor="${LINE}" style="width:104px;height:104px;padding:0;border-radius:10px;${lock(LINE)}"><img src="${esc(cover)}" width="104" height="104" alt="cover art: ${esc(it.beat_title)}" style="display:block;width:104px;height:104px;border:0;border-radius:10px;object-fit:cover;${t(10, WHITE, 'line-height:14px;')}"></td>
<td valign="middle" bgcolor="${BLACK}" style="padding:0 0 0 20px;${lock(BLACK)}">${words}</td>`
      : `<td valign="middle" bgcolor="${BLACK}" style="padding:0;${lock(BLACK)}">${words}</td>`
    return `<table role="presentation" class="bg" width="100%" bgcolor="${BLACK}" cellpadding="0" cellspacing="0" border="0" style="margin:${i ? 20 : 16}px 0 0;${lock(BLACK)}"><tr>
${art}
</tr></table>`
  }

  // footer: the Koast logo, the landing page's socials (same set, order and links) as opaque hosted icons, the site line
  const icons = socials.length
    ? `<table role="presentation" bgcolor="${BLACK}" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0 0;${lock(BLACK)}"><tr>${socials
        .map(
          (sc, i) =>
            `<td bgcolor="${BLACK}" style="padding:0 ${i === socials.length - 1 ? 0 : 18}px 0 0;${lock(BLACK)}"><a class="social" href="${esc(sc.href)}" style="text-decoration:none;"><img src="${esc(origin)}/assets/email-${esc(sc.label)}.png" width="24" height="24" alt="${esc(sc.label)}" style="display:block;width:24px;height:24px;border:0;${lock(BLACK)}${t(11, WHITE, 'line-height:24px;')}"></a></td>`,
        )
        .join('')}</tr></table>`
    : ''
  const logoImg = (w: number, h: number) =>
    `<a href="${esc(origin)}" style="text-decoration:none;"><img src="${esc(origin)}/assets/email-logo.png" width="${w}" height="${h}" alt="koast" style="display:block;width:${w}px;height:${h}px;border:0;${lock(BLACK)}${t(18, WHITE, 'font-weight:800;')}"></a>`

  const PAGE = INK3
  const reassert = `.bg,body{background-color:${BLACK}!important;background-image:linear-gradient(${BLACK},${BLACK})!important}.pg{background-color:${PAGE}!important;background-image:linear-gradient(${PAGE},${PAGE})!important}.tx{color:${WHITE}!important}.mu{color:${WHITE}!important}.dm{color:${WHITE}!important}.btn{background-color:${WHITE}!important;color:${INK}!important}`
  const html = `<!DOCTYPE html>
<html lang="en" bgcolor="${PAGE}" style="color-scheme:dark only;${lock(PAGE)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark only">
<meta name="supported-color-schemes" content="dark only">
<title>${esc(subject)}</title>
<link href="${FONT_CSS}" rel="stylesheet">
<style>
:root{color-scheme:dark only;supported-color-schemes:dark only}
${reassert}
@media (prefers-color-scheme:dark){${reassert}}
[data-ogsc] .btn{color:${INK}!important}[data-ogsb] .btn{background-color:${WHITE}!important}
[data-ogsc] .tx{color:${WHITE}!important}[data-ogsc] .mu{color:${WHITE}!important}[data-ogsc] .dm{color:${WHITE}!important}
[data-ogsb] .bg,[data-ogsb] body{background-color:${BLACK}!important;background-image:linear-gradient(${BLACK},${BLACK})!important}
[data-ogsb] .pg{background-color:${PAGE}!important;background-image:linear-gradient(${PAGE},${PAGE})!important}
${GMAIL_BLEND_CSS}
@media (max-width:480px){.outer{padding:16px 10px!important}.cpad{padding-left:22px!important;padding-right:22px!important}.lg1{padding-left:9px!important;padding-right:22px!important}.lg2{padding-left:11px!important;padding-right:22px!important}.h1{font-size:30px!important;line-height:34px!important}}
</style>
</head>
<body class="body pg" bgcolor="${PAGE}" style="margin:0;padding:0;${lock(PAGE)}color:${WHITE} !important;-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(`ORDER CONFIRMED. ${intro}`)}</div>
<table role="presentation" class="pg" width="100%" bgcolor="${PAGE}" cellpadding="0" cellspacing="0" border="0" style="${lock(PAGE)}">
<tr><td align="center" class="pg outer" bgcolor="${PAGE}" style="padding:40px 16px;${lock(PAGE)}">
<table role="presentation" class="bg card" width="100%" bgcolor="${BLACK}" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;border:0;border-radius:16px;${lock(BLACK)}">
${section('40px 40px 0 27px', logoImg(120, 52), 'lg1')}
${section('40px 40px 0', ink(`<h1 class="tx h1" style="margin:0;${t(36, WHITE, 'line-height:40px;font-weight:800;letter-spacing:-0.03em;')}">ORDER CONFIRMED.</h1>
<p class="dm" style="margin:10px 0 0;${t(13, WHITE, 'line-height:18px;')}">${esc(date)}</p>
<p class="mu" style="margin:20px 0 0;${t(16, WHITE, 'line-height:24px;')}">${esc(intro)}</p>`))}
${section('36px 40px 0', `${ink(eyebrow('Your order'))}
${items.map(itemRow).join('\n')}`)}
${section('32px 40px 0', `${emailButton(url, cta, { keepCase: true, margin: '0', full: true, origin })}
${ink(`<p class="dm" style="margin:14px 0 0;${t(12, WHITE, 'line-height:18px;')}">${esc(retention)}</p>`)}`)}
${section('40px 40px 0', `${ink(eyebrow('Payment'))}
<div style="margin:16px 0 0;">${kv(payment, priced)}</div>`)}
${section('40px 40px 0', ink(`${eyebrow('Need help?')}
<p class="mu" style="margin:12px 0 0;${t(15, WHITE, 'line-height:23px;')}">reply to this email and we’ll sort it out.</p>`))}
<tr><td class="cpad" ${cell('40px 40px 0')}>${table(rule())}</td></tr>
${section('32px 40px 0 29px', logoImg(96, 42), 'lg2')}
${section('0 40px 40px', `${icons}
${ink(`<p class="dm" style="margin:16px 0 0;${t(12, WHITE, 'line-height:18px;')}">koast · <a class="dm" href="${esc(origin)}" style="color:${WHITE} !important;text-decoration:none;">koast.studio</a></p>`)}`)}
</table>
</td></tr>
</table>
</body>
</html>`

  // plain text: the same parts, in the same order
  const text = [
    'ORDER CONFIRMED.',
    date,
    '',
    intro,
    '',
    '---',
    '',
    'YOUR ORDER',
    ...items.flatMap((it, i) => [...(i ? [''] : []), it.beat_title, ...(what(it) ? [what(it)] : []), ...(priceText(it) ? [priceText(it)] : [])]),
    '',
    `${cta}: ${url}`,
    retention,
    '',
    '---',
    '',
    'PAYMENT',
    ...payment.map(([k, v]) => `${k}: ${v}`),
    '',
    '---',
    '',
    'NEED HELP?',
    'reply to this email and we’ll sort it out.',
    '',
    '---',
    '',
    ...socials.map((sc) => `${sc.label}: ${sc.href}`),
    'koast · koast.studio',
  ].join('\n')

  return { subject, html, text }
}

/* ---------------- download page ---------------- */

const PAGE_CSS = `
:root{color-scheme:dark}
*{box-sizing:border-box}
html{background:${INK};-webkit-tap-highlight-color:transparent}
::selection{background:${BONE};color:${INK}}
.btn,.btn-line{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}
.btn::selection,.btn *::selection,.btn-line::selection,.btn-line *::selection{background:transparent}
body{margin:0;background:${INK};color:${BONE};font-family:${FONT};-webkit-font-smoothing:antialiased;line-height:1.5;font-size:16px}
main{max-width:680px;margin:0 auto;padding:max(28px,env(safe-area-inset-top)) 20px max(56px,env(safe-area-inset-bottom))}
.logo{display:inline-block;margin-bottom:56px}
.logo img{display:block;width:84px;height:auto}
.label{margin:0;font-size:11px;line-height:16px;letter-spacing:.14em;text-transform:uppercase;font-weight:600;color:${BONE}}
h1{margin:14px 0 0;font-size:clamp(2.6rem,9vw,4.5rem);line-height:.95;font-weight:800;letter-spacing:-.05em;text-transform:lowercase;overflow-wrap:anywhere}
.meta{margin:18px 0 0;color:${BONE};font-size:15px}
.order{margin-top:28px}
.item{display:flex;align-items:center;gap:16px;margin:0 0 12px}
.item-line{margin:0;min-width:0;font-size:18px;line-height:1.35;overflow-wrap:anywhere}
.item-title{font-weight:700;color:${BONE}}
.tier{color:${BONE};font-weight:400}
.meta-line{margin:0;color:${BONE};font-size:15px;line-height:1.55}
.beat{margin-top:44px}
h2{margin:0;padding-bottom:14px;font-size:20px;line-height:1.2;font-weight:700;letter-spacing:-.02em;overflow-wrap:anywhere}
.beat ul{border-top:1px solid ${LINE}}
.cover{flex:none;display:block;width:72px;height:72px;overflow:hidden;border-radius:8px;background:${LINE}}
.cover img{display:block;width:100%;height:100%;object-fit:cover}
@media (min-width:560px){.cover{width:88px;height:88px}}
ul{list-style:none;margin:0;padding:0}
.beat li{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:14px 0;border-bottom:1px solid ${LINE}}
.fname{display:block;font-size:15px;overflow-wrap:anywhere}
.fmeta{display:block;font-size:13px;color:${BONE};margin-top:2px}
.btn{flex:none;display:inline-flex;align-items:center;justify-content:center;height:44px;padding:0 20px;border-radius:999px;background:#fff;color:${INK};text-decoration:none;font-size:14px;font-weight:600;text-transform:lowercase;transition:transform .15s ease,background-color .15s ease}
.btn-line{display:inline-flex;align-items:center;justify-content:center;height:40px;padding:0 18px;border-radius:999px;border:1px solid ${LINE};color:${BONE};text-decoration:none;font-size:14px;font-weight:500;transition:transform .15s ease,border-color .15s ease}
@media (hover:hover) and (pointer:fine){.btn:hover{background:${BONE}}.btn-line:hover{border-color:${BONE}}}
.btn:active{transform:scale(.97);background:${BONE}}
.btn-line:active{transform:scale(.97);border-color:${BONE}}
.btn:focus-visible,.btn-line:focus-visible,.logo:focus-visible{outline:2px solid ${BONE};outline-offset:3px}
.license{margin-top:28px}
.terms{margin:10px 0 0;font-size:13px;line-height:1.7;color:${BONE};white-space:pre-wrap;overflow-wrap:anywhere}
.custom{margin-top:20px}
.cnote{margin:6px 0 0;font-size:12px;color:${BONE}}
.lic-dl{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-top:18px}
.lic-dl .btn{min-width:80px}
.lic-sum{margin:8px 0 0;font-size:15px;color:${BONE}}
.lic-facts{margin:14px 0 0;padding:0;display:grid;gap:10px}
.lic-facts div{display:block}
.lic-facts dt{font-size:11px;line-height:16px;letter-spacing:.12em;text-transform:uppercase;font-weight:600;color:${BONE}}
.lic-facts dd{margin:1px 0 0;font-size:14px;line-height:1.45;color:${BONE};overflow-wrap:anywhere}
.lic-full{margin-top:14px}
.lic-full summary{list-style:none;cursor:pointer;user-select:none}
.lic-full summary::-webkit-details-marker{display:none}
.lic-full .when-open,.lic-full[open] .when-closed{display:none}
.lic-full[open] .when-open{display:inline}
.lic-full[open] summary{margin-bottom:6px}
.note{margin:56px 0 0;padding-top:20px;border-top:1px solid ${LINE};font-size:13px;color:${BONE}}
footer{margin-top:28px;font-size:13px;color:${BONE}}
footer p{margin:0}
.socials{display:flex;align-items:center;gap:8px;list-style:none;margin:0 0 10px -12px;padding:0}
.socials li{display:block;padding:0;border:0}
.socials a{display:grid;place-items:center;width:48px;height:48px;border-radius:999px;color:${BONE};opacity:.85;touch-action:manipulation;transition:opacity .15s ease,transform .15s ease}
@media (hover:hover) and (pointer:fine){.socials a:hover{opacity:1;color:${BONE}}}
.socials a:active{transform:scale(.92)}
.socials a:focus-visible{opacity:1;outline:2px solid ${BONE};outline-offset:2px}
footer a{color:${BONE};text-decoration:none}
footer a:hover{color:${BONE}}
@media (prefers-reduced-motion:reduce){.btn,.btn-line{transition:none}.btn:active,.btn-line:active{transform:none}}
`

function page(title: string, body: string, socials: { label: string; href: string }[] = []): string {
  // the landing page's socials (same set, order and links), drawn with the landing marks (src/components/social-marks.ts)
  const icons = socials.length
    ? `<ul class="socials" aria-label="follow koast">${socials
        .map((sc) => `<li><a href="${esc(sc.href)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(sc.label)}">${markSvg(sc.label)}</a></li>`)
        .join('')}</ul>`
    : ''
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<meta name="theme-color" content="${INK}">
<title>${esc(title)}</title>
<link rel="icon" href="/favicon.ico">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter+Tight:wght@400..800&display=swap" rel="stylesheet">
<style>${PAGE_CSS}</style>
</head>
<body><main>
<a class="logo" href="/" aria-label="koast.studio home"><img src="/assets/koast.studio-logo.png" width="84" alt="koast"></a>
${body}
<footer>${icons}<p>koast · <a href="/">koast.studio</a></p></footer>
</main></body>
</html>`
}

/** files: the deliverable files only (artwork excluded). covers: beat id -> its scoped /cover/... image address. */
/**
 * socials: the landing page's social links (functions/_lib/socials.ts), drawn in the footer with the landing marks.
 * The page: headline, the item(s) with the order on the very next line (then paid, date), then per beat its files
 * and its terms (pdf / txt, the full text collapsed). No receipt / order header; "license" (as a word) at most twice
 * in the page's own copy (the license text itself, inside "read the full terms", is the document, not page copy).
 */
export function downloadPage(sale: SaleRow, items: ItemRow[], files: FileRow[], token: string, covers: Record<string, string> = {}, socials: { label: string; href: string }[] = []): string {
  const order = orderFor(sale)
  const ids = new Set(items.map((i) => i.id))
  const many = items.length > 1
  const mineOf = (it: ItemRow, i: number) => files.filter((f) => (f.item_id && ids.has(f.item_id) ? f.item_id === it.id : i === 0))
  // in a sale where other beats have files, a beat without any says so (same words as the email)
  const tag = (it: ItemRow, i: number) => (files.length && !mineOf(it, i).length ? ` · ${NO_FILES}` : '')
  // the item(s), each with its cover (display only, scoped image address; a tidy tile while loading or if it fails)
  const itemRows = items
    .map((it, i) => {
      const cover = covers[it.id]
      const thumb = cover
        ? `<span class="cover"><img src="${esc(cover)}" width="112" height="112" alt="cover art for ${esc(it.beat_title)}" decoding="async" onerror="this.style.visibility='hidden'"></span>`
        : ''
      return `<div class="item${thumb ? ' has-cover' : ''}">${thumb}<p class="item-line"><span class="item-title">${esc(it.beat_title)}</span> <span class="tier">· ${esc(it.license_name)}${esc(tag(it, i))}</span></p></div>`
    })
    .join('')
  const meta = [`order ${order}`, paidLine(sale), longDate(sale.paid_at ?? sale.created_at)].filter(Boolean) as string[]
  const beats = items
    .map((it, i) => {
      const mine = mineOf(it, i)
      const list = mine.length
        ? `<ul>${mine
            .map(
              (f) =>
                `<li><span><span class="fname">${esc(f.filename)}</span><span class="fmeta">${esc(kindLabel(f.kind))} · ${esc(size(f.size))}</span></span><a class="btn" href="/d/${token}/${esc(f.id)}" download aria-label="download ${esc(f.filename)}">download</a></li>`,
            )
            .join('')}</ul>`
        : ''
      const custom = it.custom_terms.trim() ? `<div class="custom"><p class="label">custom terms</p><p class="cnote">${esc(CUSTOM_NOTE)}</p><div class="terms">${esc(it.custom_terms)}</div></div>` : ''
      // the terms, collapsed: the kind (and custom terms, if any), who it's between, pdf / txt, and the full text only
      // when expanded. Built from the same stored copy as the pdf and txt files
      const copy = licenseCopy(sale, it, items)
      const sum = [it.license_name, qualifier(copy.title), it.custom_terms.trim() ? 'custom terms' : ''].filter(Boolean).join(' · ')
      const facts = licenseTable(sale, it, items)
        .filter(([k]) => k === 'Licensor' || k === 'Licensee')
        .map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`)
        .join('')
      const dl = (ext: 'txt' | 'pdf') => `<a class="btn" href="/d/${token}/${formatPath(i, ext)}" download aria-label="${ext}: ${esc(it.beat_title)}">${ext}</a>`
      return `<section class="beat" aria-label="${esc(it.beat_title)}">
${many ? `<h2>${esc(it.beat_title)}</h2>` : ''}
${list}
<div class="license"><p class="label">${many ? 'terms' : 'license'}</p><p class="lic-sum">${esc(sum)}</p>
<dl class="lic-facts">${facts}</dl>
<div class="lic-dl">${dl('pdf')}${dl('txt')}</div>
<details class="lic-full"><summary class="btn-line"><span class="when-closed">read the full terms</span><span class="when-open">hide the full terms</span></summary>
<div class="terms">${esc(copy.body)}</div>${custom}</details></div>
</section>`
    })
    .join('\n')
  return page(
    `${many ? `${items.length} beats` : items[0].beat_title} · ${order}`,
    `<h1>${files.length ? 'your files.' : many ? 'your licenses.' : 'your license.'}</h1>
<div class="order">${itemRows}${meta.map((m) => `<p class="meta-line">${esc(m)}</p>`).join('')}</div>
${beats}
<p class="note">${esc(RETENTION_NOTE.replace('reply and', 'reply to your email from koast and'))}</p>`,
    socials,
  )
}

export function inactivePage(): string {
  return page(
    'link not active · koast',
    `<p class="label">download</p>
<h1>link not active.</h1>
<p class="meta">it may have been replaced with a newer one, or the order isn’t complete yet. check your latest email from koast, or reply to it and we’ll help.</p>`,
  )
}

export function unavailablePage(): string {
  return page('downloads unavailable · koast', `<p class="label">download</p><h1>back soon.</h1><p class="meta">downloads are offline right now. try again in a little while.</p>`)
}
