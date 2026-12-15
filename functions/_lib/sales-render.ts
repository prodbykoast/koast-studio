// HTML + plain text for the delivery email, the customer download page (/d/<token>) and the license files
// (/d/<token>/license[-n].txt|pdf). Koast look: true black, cream type, small tracked labels, hairlines, lots of
// air. No cards or panels. A sale can carry several beats; each one shows its own license.
import { textPdf, type PdfImage, type PdfLine } from './pdf'
import { LOGO } from './license-logo'
import { markSvg } from '../../src/components/social-marks'
import type { FileRow, ItemRow, SaleRow } from './sales'
import { feeText, hasAmount, longDate, orderFor, paidText } from './sales'

const BLACK = '#000000'
const INK = '#060606'
const LINE = '#1f1f22'
const BONE = '#efe7d6'
const MUTE = '#a9a397'
const DIM = '#858075'
const FONT = `'Inter Tight', 'Helvetica Neue', Helvetica, Arial, sans-serif`
const WHITE = '#ffffff'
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

/** The "Paid" row, or none when the sale states no amount. The order-total note only goes with a real amount. */
function paidRow(sale: SaleRow, count: number): [string, string][] {
  const p = paidLine(sale)
  if (!p) return []
  return [['Paid', count > 1 && hasAmount(sale) && sale.payment_method !== 'free' ? `${p} (order total, ${count} beats)` : p]]
}

/** Who grants the license, as every license document and the email name it: exactly "Koast". */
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
 * The site's primary button (.btn-solid in src/index.css) as email markup: white pill, 1px white border, #060606
 * text, Inter Tight 600 at 15px, line-height 1, 0 24px side padding, 48px tall, lowercase, normal letter-spacing.
 * The 1px border is a locked (gradient) white ring around an unlocked white pill: in Gmail's forced inversion the
 * pill and its text flip together (light text on black) inside a ring that stays white, so it reads as an outlined
 * pill instead of vanishing into the black page. Everywhere else it renders exactly like the site button.
 */
export function emailButton(href: string, text: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0 0;"><tr>
${pillCell(href, text, '15px 24px 16px', 15)}
</tr></table>`
}

/**
 * One pill (ring cell + link), shared by the main button and the smaller license buttons. It stays a white pill with
 * dark text in Gmail's dark mode too:
 *  - the white fill is a background-image gradient as well as a colour; Gmail's inversion rewrites colours but never
 *    images, so the pill stays white (the "gradient lock");
 *  - the label sits in three spans (.bm > .bdf > .bt). Only in Gmail (`u + .body`, see BUTTON_BLEND_CSS) the label is
 *    set light (#f9f9f9, from the stylesheet, which Gmail leaves alone), then blended: .bdf (black, difference) turns
 *    the light text dark and its black ground white, and .bm (white, multiply) lays that onto the white pill
 *    unchanged. Result: dark text on white, inverted or not. Everywhere else the spans carry no style and the label
 *    is the link's own #060606.
 */
function pillCell(href: string, text: string, pad: string, size: number): string {
  const white = `background-color:${WHITE} !important;background-image:linear-gradient(${WHITE},${WHITE}) !important;`
  return `<td class="btn-ring" bgcolor="${WHITE}" style="padding:1px;border-radius:999px;${white}"><a class="btn" href="${esc(href)}" style="display:inline-block;${white}border-radius:999px;padding:${pad};font-family:${SITE_FONT};font-size:${size}px;font-weight:600;line-height:${size}px;letter-spacing:normal;text-transform:lowercase;white-space:nowrap;color:${INK} !important;text-decoration:none;"><span class="bm"><span class="bdf"><span class="bt">${esc(text)}</span></span></span></a></td>`
}

/** Gmail-only CSS for the pill labels (see pillCell): light text blended to dark on a white ground. */
export const BUTTON_BLEND_CSS = `u + .body .bm{background:${WHITE};mix-blend-mode:multiply}
u + .body .bdf{background:${BLACK};mix-blend-mode:difference}
u + .body .bt{color:#f9f9f9!important}`

/** The license downloads in the email: two smaller pills side by side, "pdf" and "txt", on the black page. */
export function emailLicenseButtons(pdf: string, txt: string): string {
  const lock = `background-color:${BLACK} !important;background-image:linear-gradient(${BLACK},${BLACK}) !important;`
  return `<table role="presentation" bgcolor="${BLACK}" cellpadding="0" cellspacing="0" border="0" style="margin:12px 0 0;${lock}"><tr>
${pillCell(pdf, 'pdf', '11px 20px 12px', 13)}
<td width="8" bgcolor="${BLACK}" style="width:8px;font-size:1px;line-height:1px;${lock}">&nbsp;</td>
${pillCell(txt, 'txt', '11px 20px 12px', 13)}
</tr></table>`
}

/** Custom terms for the email: word for word up to 600 characters; longer terms are cut at a word and point to the full license. */
export const EMAIL_TERMS_MAX = 600
function shortTerms(raw: string): string {
  const t = raw.trim()
  if (t.length <= EMAIL_TERMS_MAX) return t
  const cut = t.slice(0, EMAIL_TERMS_MAX).replace(/\s+\S*$/, '')
  return `${cut}… (continued in the full terms)`
}

/** fileCount: deliverable files (artwork excluded). covers: beat id -> absolute cover image address (scoped, image only). */
/** fileCounts: beat id -> its deliverable file count (marks the beats that go out as their license only). */
/** socials: the landing page's social links (functions/_lib/socials.ts), drawn as hosted icons in the footer. */
export function deliveryEmail({ sale, items, url, origin, fileCount, fileCounts, covers = {}, socials = [] }: { sale: SaleRow; items: ItemRow[]; url: string; origin: string; fileCount?: number; fileCounts?: Record<string, number>; covers?: Record<string, string>; socials?: { label: string; href: string }[] }) {
  const order = orderFor(sale)
  const many = items.length > 1
  // "BEAT" · your files are ready   /   "BEAT" + 2 more · your files are ready (no order number: it's in the body)
  const first = sale.customer_name.split(/\s+/)[0] || sale.customer_name
  const date = longDate(sale.paid_at ?? sale.created_at)
  // license only (no files; cover art doesn't count): say what they actually get
  const licOnly = fileCount === 0
  // a beat with no files of its own (license-only sale, or one beat of a mixed sale) says so wherever it is listed
  const bare = (it: ItemRow) => licOnly || (fileCounts ? (fileCounts[it.id] ?? 0) === 0 : false)
  // a whole license-only send says so in the headline; in a mixed sale the beats without files are marked
  const tag = (it: ItemRow) => (!licOnly && bare(it) ? ` · ${NO_FILES}` : '')
  const retention = RETENTION_NOTE
  const ready = licOnly ? (many ? 'your licenses are ready' : 'your license is ready') : 'your files are ready'
  const subject = `"${items[0].beat_title}"${many ? ` + ${items.length - 1} more` : ''} · ${ready}`
  // short and scannable: headline, one line, the button, the details, then the terms as pdf / txt. The word
  // "license" appears at most twice in the whole email (the headline of a license-only send, and the terms label);
  // the full text lives in the pdf / txt and on the download page, never in the body or as an attachment
  const intro = licOnly
    ? `thanks ${first}. it covers ${many ? `${items.length} beats` : `“${items[0].beat_title}”`}.`
    : `thanks ${first}. ${many ? `your ${items.length} beats are` : `“${items[0].beat_title}” is`} ready to download.`

  // the item(s) first, the order number on the very next line, then how it was paid and when (no receipt header)
  const summary: [string, string][] = [
    ...items.map((it): [string, string] => [many ? 'Beat' : 'Item', `${it.beat_title} · ${it.license_name}${tag(it)}`]),
    ['Order', order],
    ...paidRow(sale, 1),
    ['Date', date],
  ]

  // Dark mode defenses, in layers, because no single one holds in every client (Gmail iOS fully inverts flat colors
  // and ignores color-scheme):
  //  1. color-scheme "dark only" metas + :root, a prefers-color-scheme block and Outlook.com's [data-ogsc]/[data-ogsb]
  //     hooks re-asserting the colors (clients that honor them leave the email alone).
  //  2. bgcolor="#000000" on html, body and every wrapper table / row / cell.
  //  3. inline color / background-color with !important on every element (head styles get stripped in places).
  //  4. a black linear-gradient background-image next to the solid black: inverting clients flip flat colors but leave
  //     background images, so the ground stays black. The solid color is the fallback where gradients are dropped.
  //  5. Gmail inverts text colors too, which would put dark text on that locked black. Text sits in two blend layers
  //     (Gmail-only selector "u + .body"): when Gmail inverts, "difference" against the inverted (white) layer undoes the
  //     inversion exactly; with no inversion both layers are black and change nothing.
  //  6. the logo has its black background baked in (opaque PNG): no white-on-transparent art that can vanish on white.
  //  7. the button (emailButton) keeps an unlocked white pill inside a locked white 1px ring: its ground and text invert
  //     together, so it stays readable either way, and the ring keeps the pill's outline on the black page.
  const lock = (c: string) => `background-color:${c} !important;background-image:linear-gradient(${c},${c}) !important;`
  const cell = (pad: string, extra = '') => `bgcolor="${BLACK}" style="padding:${pad};${lock(BLACK)}${extra}"`
  const t = (size: number, color: string, extra = '') => `font-family:${FONT};font-size:${size}px;color:${color} !important;${extra}`
  const ink = (s: string) => `<div class="gs"><div class="gd">${s}</div></div>`
  const rule = `<tr><td height="1" bgcolor="${LINE}" style="height:1px;font-size:1px;line-height:1px;${lock(LINE)}">&nbsp;</td></tr>`
  const label = (s: string) => `<p class="dm" style="margin:0;${t(11, DIM, 'line-height:16px;letter-spacing:0.14em;text-transform:uppercase;font-weight:600;')}">${esc(s)}</p>`
  const link = (href: string, s: string) => `<a class="tx" href="${esc(href)}" style="color:${BONE} !important;text-decoration:underline;">${s}</a>`

  const rows = summary
    .map(
      ([k, v], i) => `<tr>
<td valign="top" class="dm" bgcolor="${BLACK}" style="padding:${i ? 10 : 0}px 16px 0 0;${lock(BLACK)}${t(12, DIM, 'line-height:18px;white-space:nowrap;')}">${ink(esc(k))}</td>
<td valign="top" align="right" class="tx" bgcolor="${BLACK}" style="padding:${i ? 10 : 0}px 0 0;${lock(BLACK)}${t(13, BONE, 'line-height:18px;text-align:right;')}">${ink(esc(v))}</td>
</tr>`,
    )
    .join('')

  // the beat title + license, with its cover art beside it when there is one. The image has a fixed size and alt text,
  // so with images blocked the row keeps its shape and still reads (the title is real text, not part of the image).
  // The image sits outside the Gmail blend layers (ink), which would otherwise invert the picture.
  const titleText = (it: ItemRow) => `<p class="tx" style="margin:0;${t(15, BONE, 'line-height:22px;font-weight:600;')}">${esc(it.beat_title)}</p>
<p class="mu" style="margin:2px 0 0;${t(13, MUTE, 'line-height:20px;')}">${esc(it.license_name)}${esc(tag(it))}</p>`
  const heading = (it: ItemRow) => {
    const cover = covers[it.id]
    if (!cover) return `<div style="margin:10px 0 0;">${ink(titleText(it))}</div>`
    return `<table role="presentation" bgcolor="${BLACK}" cellpadding="0" cellspacing="0" border="0" style="margin:14px 0 0;${lock(BLACK)}"><tr>
<td width="72" valign="middle" bgcolor="${LINE}" style="width:72px;height:72px;padding:0;border-radius:6px;${lock(LINE)}"><img src="${esc(cover)}" width="72" height="72" alt="cover art: ${esc(it.beat_title)}" style="display:block;width:72px;height:72px;border:0;border-radius:6px;object-fit:cover;${t(10, DIM, 'line-height:14px;')}"></td>
<td valign="middle" bgcolor="${BLACK}" style="padding:0 0 0 16px;${lock(BLACK)}">${ink(titleText(it))}</td>
</tr></table>`
  }

  const blocks = items
    .map((it, i) => {
      const terms = shortTerms(it.custom_terms)
      const custom = terms
        ? `<p class="dm" style="margin:20px 0 6px;${t(11, DIM, 'line-height:16px;letter-spacing:0.14em;text-transform:uppercase;font-weight:600;')}">custom terms</p>
<p class="dm" style="margin:0 0 6px;${t(11, DIM, 'line-height:16px;')}">${esc(CUSTOM_NOTE)}</p>
<p class="mu" style="margin:0;${t(12, MUTE, 'line-height:19px;')}">${verbatim(terms)}</p>`
        : ''
      return `<div style="margin:${i ? 28 : 0}px 0 0;">${heading(it)}
${custom ? ink(custom) : ''}
${emailLicenseButtons(`${url}/${formatPath(i, 'pdf')}`, `${url}/${formatPath(i, 'txt')}`)}</div>`
    })
    .join('\n')
  const licenses = `${rule}
<tr><td ${cell('32px 0')}>${ink(label(many ? 'licenses' : 'license'))}
${blocks}</td></tr>`

  // footer: the landing page's socials (same set, order and links) as hosted icons. Opaque bone-on-black PNGs
  // (public/assets/email-<label>.png, scripts/make-email-icons.mjs): no inverting client can wash them out
  const icons = socials.length
    ? `<table role="presentation" bgcolor="${BLACK}" cellpadding="0" cellspacing="0" border="0" style="margin:16px 0 0;${lock(BLACK)}"><tr>${socials
        .map(
          (sc, i) =>
            `<td bgcolor="${BLACK}" style="padding:0 ${i === socials.length - 1 ? 0 : 18}px 0 0;${lock(BLACK)}"><a class="social" href="${esc(sc.href)}" style="text-decoration:none;"><img src="${esc(origin)}/assets/email-${esc(sc.label)}.png" width="24" height="24" alt="${esc(sc.label)}" style="display:block;width:24px;height:24px;border:0;${lock(BLACK)}${t(11, DIM, 'line-height:24px;')}"></a></td>`,
        )
        .join('')}</tr></table>`
    : ''

  // the button reads exactly "download" (and so does its plain-text line)
  const cta = 'download'
  const reassert = `.bg,body{background-color:${BLACK}!important;background-image:linear-gradient(${BLACK},${BLACK})!important}.tx{color:${BONE}!important}.mu{color:${MUTE}!important}.dm{color:${DIM}!important}.btn{background-color:${WHITE}!important;color:${INK}!important}`
  const html = `<!DOCTYPE html>
<html lang="en" bgcolor="${BLACK}" style="color-scheme:dark only;${lock(BLACK)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark only">
<meta name="supported-color-schemes" content="dark only">
<title>koast</title>
<link href="${FONT_CSS}" rel="stylesheet">
<style>
:root{color-scheme:dark only;supported-color-schemes:dark only}
${reassert}
@media (prefers-color-scheme:dark){${reassert}}
[data-ogsc] .btn{color:${INK}!important}[data-ogsb] .btn{background-color:${WHITE}!important}
[data-ogsc] .tx{color:${BONE}!important}[data-ogsc] .mu{color:${MUTE}!important}[data-ogsc] .dm{color:${DIM}!important}
[data-ogsb] .bg,[data-ogsb] body{background-color:${BLACK}!important;background-image:linear-gradient(${BLACK},${BLACK})!important}
u + .body .gs{background:${BLACK};mix-blend-mode:screen}
u + .body .gd{background:${BLACK};mix-blend-mode:difference}
${BUTTON_BLEND_CSS}
@media (max-width:480px){.pad{padding:32px 20px!important}}
</style>
</head>
<body class="body bg" bgcolor="${BLACK}" style="margin:0;padding:0;${lock(BLACK)}color:${BONE} !important;-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(intro)}</div>
<table role="presentation" class="bg" width="100%" bgcolor="${BLACK}" cellpadding="0" cellspacing="0" border="0" style="${lock(BLACK)}">
<tr><td align="center" class="bg pad" ${cell('48px 24px')}>
<table role="presentation" class="bg" width="100%" bgcolor="${BLACK}" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;${lock(BLACK)}">
<tr><td ${cell('0 0 40px')}><a href="${esc(origin)}" style="text-decoration:none;"><img src="${esc(origin)}/assets/email-logo.png" width="120" height="52" alt="koast" style="display:block;width:120px;height:52px;border:0;${lock(BLACK)}${t(18, BONE, 'font-weight:800;')}"></a></td></tr>
<tr><td ${cell('0 0 32px')}>${ink(`<h1 class="tx" style="margin:0;${t(24, BONE, 'line-height:30px;font-weight:700;letter-spacing:-0.01em;')}">${ready}.</h1>
<p class="mu" style="margin:10px 0 0;${t(14, MUTE, 'line-height:22px;')}">${esc(intro)}</p>`)}
${emailButton(url, cta)}
${ink(`<p class="dm" style="margin:16px 0 0;${t(12, DIM, 'line-height:18px;')}">${esc(retention)}</p>`)}</td></tr>
${rule}
<tr><td ${cell('28px 0 32px')}><table role="presentation" class="bg" width="100%" bgcolor="${BLACK}" cellpadding="0" cellspacing="0" border="0" style="${lock(BLACK)}">${rows}</table></td></tr>
${licenses}
${rule}
<tr><td ${cell('28px 0 0')}>${ink(`<p class="mu" style="margin:0;${t(12, MUTE, 'line-height:18px;')}">questions? reply to this email.</p>`)}
${icons}
${ink(`<p class="dm" style="margin:16px 0 0;${t(12, DIM, 'line-height:18px;')}">koast · ${link(origin, 'koast.studio').replace(`color:${BONE}`, `color:${DIM}`).replace('underline', 'none').replace('class="tx"', 'class="dm"')}</p>`)}</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`

  // plain text: the same parts, in the same order
  const text = [
    `${ready}.`,
    intro.replace(/[“”]/g, '"'),
    '',
    `${cta}: ${url}`,
    retention,
    '',
    '---',
    '',
    ...summary.map(([k, v]) => `${k}: ${v}`),
    '',
    '---',
    '',
    many ? 'LICENSES' : 'LICENSE',
    ...items.flatMap((it, i) => [
      ...(i ? [''] : []),
      `${it.beat_title} · ${it.license_name}${tag(it)}`,
      ...(shortTerms(it.custom_terms) ? ['', 'CUSTOM TERMS', `(${CUSTOM_NOTE_DOC.replace('the license above', 'the terms above')})`, shortTerms(it.custom_terms)] : []),
      `pdf: ${url}/${formatPath(i, 'pdf')}`,
      `txt: ${url}/${formatPath(i, 'txt')}`,
    ]),
    '',
    '---',
    '',
    'questions? reply to this email.',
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
.label{margin:0;font-size:11px;line-height:16px;letter-spacing:.14em;text-transform:uppercase;font-weight:600;color:${DIM}}
h1{margin:14px 0 0;font-size:clamp(2.6rem,9vw,4.5rem);line-height:.95;font-weight:800;letter-spacing:-.05em;text-transform:lowercase;overflow-wrap:anywhere}
.meta{margin:18px 0 0;color:${MUTE};font-size:15px}
.order{margin-top:28px}
.item{display:flex;align-items:center;gap:16px;margin:0 0 12px}
.item-line{margin:0;min-width:0;font-size:18px;line-height:1.35;overflow-wrap:anywhere}
.item-title{font-weight:700;color:${BONE}}
.tier{color:${MUTE};font-weight:400}
.meta-line{margin:0;color:${MUTE};font-size:15px;line-height:1.55}
.beat{margin-top:44px}
h2{margin:0;padding-bottom:14px;font-size:20px;line-height:1.2;font-weight:700;letter-spacing:-.02em;overflow-wrap:anywhere}
.beat ul{border-top:1px solid ${LINE}}
.cover{flex:none;display:block;width:72px;height:72px;overflow:hidden;border-radius:8px;background:${LINE}}
.cover img{display:block;width:100%;height:100%;object-fit:cover}
@media (min-width:560px){.cover{width:88px;height:88px}}
ul{list-style:none;margin:0;padding:0}
.beat li{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:14px 0;border-bottom:1px solid ${LINE}}
.fname{display:block;font-size:15px;overflow-wrap:anywhere}
.fmeta{display:block;font-size:13px;color:${DIM};margin-top:2px}
.btn{flex:none;display:inline-flex;align-items:center;justify-content:center;height:44px;padding:0 20px;border-radius:999px;background:#fff;color:${INK};text-decoration:none;font-size:14px;font-weight:600;text-transform:lowercase;transition:transform .15s ease,background-color .15s ease}
.btn-line{display:inline-flex;align-items:center;justify-content:center;height:40px;padding:0 18px;border-radius:999px;border:1px solid ${LINE};color:${BONE};text-decoration:none;font-size:14px;font-weight:500;transition:transform .15s ease,border-color .15s ease}
@media (hover:hover) and (pointer:fine){.btn:hover{background:${BONE}}.btn-line:hover{border-color:${MUTE}}}
.btn:active{transform:scale(.97);background:${BONE}}
.btn-line:active{transform:scale(.97);border-color:${MUTE}}
.btn:focus-visible,.btn-line:focus-visible,.logo:focus-visible{outline:2px solid ${BONE};outline-offset:3px}
.license{margin-top:28px}
.terms{margin:10px 0 0;font-size:13px;line-height:1.7;color:${MUTE};white-space:pre-wrap;overflow-wrap:anywhere}
.custom{margin-top:20px}
.cnote{margin:6px 0 0;font-size:12px;color:${DIM}}
.lic-dl{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-top:18px}
.lic-dl .btn{min-width:80px}
.lic-sum{margin:8px 0 0;font-size:15px;color:${BONE}}
.lic-facts{margin:14px 0 0;padding:0;display:grid;gap:10px}
.lic-facts div{display:block}
.lic-facts dt{font-size:11px;line-height:16px;letter-spacing:.12em;text-transform:uppercase;font-weight:600;color:${DIM}}
.lic-facts dd{margin:1px 0 0;font-size:14px;line-height:1.45;color:${MUTE};overflow-wrap:anywhere}
.lic-full{margin-top:14px}
.lic-full summary{list-style:none;cursor:pointer;user-select:none}
.lic-full summary::-webkit-details-marker{display:none}
.lic-full .when-open,.lic-full[open] .when-closed{display:none}
.lic-full[open] .when-open{display:inline}
.lic-full[open] summary{margin-bottom:6px}
.note{margin:56px 0 0;padding-top:20px;border-top:1px solid ${LINE};font-size:13px;color:${DIM}}
footer{margin-top:28px;font-size:13px;color:${DIM}}
footer p{margin:0}
.socials{display:flex;align-items:center;gap:8px;list-style:none;margin:0 0 10px -12px;padding:0}
.socials li{display:block;padding:0;border:0}
.socials a{display:grid;place-items:center;width:48px;height:48px;border-radius:999px;color:${BONE};opacity:.85;touch-action:manipulation;transition:opacity .15s ease,transform .15s ease}
@media (hover:hover) and (pointer:fine){.socials a:hover{opacity:1;color:${BONE}}}
.socials a:active{transform:scale(.92)}
.socials a:focus-visible{opacity:1;outline:2px solid ${BONE};outline-offset:2px}
footer a{color:${DIM};text-decoration:none}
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
