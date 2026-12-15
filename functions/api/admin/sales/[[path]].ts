// /api/admin/sales/* (auth: ../_middleware.ts, like every /api/admin route). One router for the sales tab:
//
// GET    /api/admin/sales?q=&status=             list (search by customer name / email / beat / order; status filter:
//                                                  all | draft | awaiting | paid | revoked | closed) + counts per filter
// POST   /api/admin/sales                         create a draft sale: {customer, items: [{beat_title, beat_ref,
//                                                  license_type, custom_terms, value_price?}], amount, payment_method, payment_label}
//                                                  (value_price: optional display-only value of a traded beat, see 0009)
//                                                  (or the older single-beat fields). License text copied in now.
// GET    /api/admin/sales/licenses                license templates
// PUT    /api/admin/sales/licenses/<type>         save a template (version + 1; past sales keep their copy)
// GET    /api/admin/sales/<id>                    sale + files + timeline + links
// PATCH  /api/admin/sales/<id>                    customer email / notes / a beat's custom terms {custom_terms: {<item id>: text}}
//                                                  / a beat's value price {value_price: {<item id>: "250" | ""}} (until delivered)
//                                                  (custom terms: draft or awaiting payment only; empty = the standard license alone)
// POST   /api/admin/sales/<id>/files              start an upload {filename, size, item_id?, slot?} -> {file, partSize, parts}
//                                                  slot: mp3 | stems (zip) | artwork (jpg/png); a new file replaces the slot's old one
// PUT    /api/admin/sales/<id>/files/<fid>/parts/<n>   one part (raw bytes)
// POST   /api/admin/sales/<id>/files/<fid>/complete    {parts: [{partNumber, etag}]}
// DELETE /api/admin/sales/<id>/files/<fid>
// GET    /api/admin/sales/<id>/files/<fid>/preview  artwork thumbnail (inline image, admin cookie only, not a download)
// POST   /api/admin/sales/<id>/record-payment     manual / free: {method, payment_ref, payment_label} -> paid, link, email
// POST   /api/admin/sales/<id>/stripe-link        draft -> awaiting_payment with a one-use Stripe payment link
// POST   /api/admin/sales/<id>/resend             same link, email again
// POST   /api/admin/sales/<id>/new-link           new link, the old one stops working
// POST   /api/admin/sales/<id>/revoke             stop all downloads for this sale
// POST   /api/admin/sales/<id>/cancel             close the sale (deactivates a pending Stripe link first)
// POST   /api/admin/sales/<id>/duplicate          a new draft for a repeat customer {include_files?: boolean}: same customer,
//                                                  beats, licenses, value prices and payment details; new id and order number,
//                                                  unpaid / unsent; files only when asked (they share the stored objects)
// DELETE /api/admin/sales/<id>                    delete for good {confirm: "<order number>"}: files removed from storage
//                                                  (objects another sale still uses are kept). Protected orders (KST-403) never.
import { json, type Env } from '../../../_lib/env'
import { getCatalog } from '../../../_lib/catalog'
import { koastParams } from '../../../_lib/stripe-owner'
import { DEFAULT_TEMPLATES, fillTemplate, isLicenseType, readTemplate, readTemplates, restateFee } from '../../../_lib/licenses'
import {
  accessOf,
  beatKey,
  publicArtwork,
  canDownload,
  canPreview,
  cleanTerms,
  CUSTOM_TERMS_MAX,
  inlineImageHeaders,
  cleanFilename,
  deliveryUrl,
  exclusiveConflicts,
  FILE_TYPES,
  getSale,
  groupFiles,
  isManual,
  isMissingSchema,
  itemsOf,
  isOpen,
  isMethod,
  issueToken,
  logEvent,
  longDate,
  MAX_FILE_BYTES,
  METHOD_LABEL,
  methodLabel,
  paidText,
  feeText,
  money,
  newId,
  nowIso,
  orderFor,
  withOrderNumber,
  orderQuery,
  PART_BYTES,
  PREVIEW_MAX,
  PAYMENT_LABEL_MAX,
  readyFiles,
  isDeliverable,
  isProtectedSale,
  releaseSaleFiles,
  salesConfig,
  sendDelivery,
  sha256Hex,
  sniffFile,
  stripe,
  storedItems,
  StripeError,
  tokenFor,
  type FileRow,
  type Method,
  type ItemRow,
  type SaleRow,
} from '../../../_lib/sales'

type Ctx = EventContext<Env, 'path', unknown>
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const MAX_JSON = 300_000
const MAX_ITEMS = 10
export const SLOTS: Record<string, string[]> = { mp3: ['mp3'], stems: ['zip'], artwork: ['jpg', 'jpeg', 'png'] }

const bad = (error: string, status = 400, extra: Record<string, unknown> = {}) => json({ error, ...extra }, { status })

/** "Night Drive (Lease v2), Harbor (Unlimited v10)" -> "Night Drive (Lease), Harbor (Unlimited)": the version is internal. */
export const hideLicenseVersion = (s: string) => s.replace(/(\([^()]*?) [vV]\d+\)/g, '$1)')

async function body(request: Request): Promise<Record<string, unknown> | Response> {
  if (!(request.headers.get('Content-Type') ?? '').includes('application/json')) return bad('expected json', 415)
  const raw = await request.text()
  if (raw.length > MAX_JSON) return bad('too large', 413)
  try {
    const v = JSON.parse(raw || '{}')
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : bad('bad json')
  } catch {
    return bad('bad json')
  }
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max + 1) : '')

/** "$50", "50.5", 50 -> cents. null if not a sane amount. */
/**
 * A beat's optional value price (display only: the receipt shows it crossed out next to "$0 / trade"). Blank = none
 * (null). Otherwise a non-negative amount in the same format as the sale amount ("250", "$1,200.50"), max $100,000.
 */
function readValuePrice(v: unknown): { cents: number | null; error?: string } {
  const raw = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : v == null ? '' : null
  if (raw === null) return { cents: null, error: 'enter an amount like 250 or 249.99, or leave it blank.' }
  if (raw === '') return { cents: null }
  if (/^-/.test(raw)) return { cents: null, error: "the value price can't be negative." }
  const cents = toCents(raw)
  if (cents === null || cents > 100_000_00) return { cents: null, error: 'enter an amount like 250 or 249.99, or leave it blank.' }
  return { cents }
}

/** Value prices need migration 0009 (sale_items.value_cents). */
async function valueUnsupported(db: D1Database): Promise<boolean> {
  return db.prepare('SELECT value_cents FROM sale_items LIMIT 0').all().then(() => false, (e) => isMissingSchema(e))
}

function toCents(v: unknown): number | null {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim().replace(/^\$/, '').replace(/,/g, '') : ''
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(s)) return null
  const [d, c = ''] = s.split('.')
  return Number(d) * 100 + Number((c + '00').slice(0, 2))
}

/** What the admin sees. The token hash never leaves the server; the link is rebuilt only if it still matches. */
async function view(env: Env, db: D1Database, sale: SaleRow, items: ItemRow[], origin: string) {
  const { token_hash: _h, ...rest } = sale
  void _h
  let download_url: string | null = null
  if (canDownload(sale) && env.DELIVERY_LINK_SECRET && sale.token_hash) {
    const token = await tokenFor(env.DELIVERY_LINK_SECRET, sale.id, sale.token_version)
    if ((await sha256Hex(token)) === sale.token_hash) download_url = deliveryUrl(origin, token)
  }
  const payment_url = sale.status === 'awaiting_payment' && sale.stripe_link_url ? `${sale.stripe_link_url}?prefilled_email=${encodeURIComponent(sale.customer_email)}` : null
  const warnings: string[] = []
  for (const it of items.filter((i) => i.license_type === 'exclusive')) {
    for (const c of await exclusiveConflicts(db, it.beat_key, sale.id)) {
      warnings.push(`another exclusive for ${items.length > 1 ? `"${it.beat_title}"` : 'this beat'}: ${orderFor(c)} (${c.customer_name}, ${c.status.replace('_', ' ')})`)
    }
  }
  return {
    ...rest,
    payment_label: sale.payment_label ?? '',
    order: orderFor(sale),
    // a real sale that can never be deleted (the server refuses; the admin hides the action and says why)
    protected: isProtectedSale(sale),
    amount: money(sale.amount_cents, sale.currency),
    amount_omitted: !!sale.amount_omitted,
    paid_text: paidText(sale),
    method_label: methodLabel(sale),
    access: accessOf(sale),
    download_url,
    payment_url,
    warnings,
  }
}

async function detail(env: Env, db: D1Database, id: string, origin: string, extra: Record<string, unknown> = {}) {
  const sale = await getSale(db, id)
  if (!sale) return bad('sale not found', 404)
  const files = (await db.prepare('SELECT * FROM sale_files WHERE sale_id = ?1 ORDER BY created_at, id').bind(id).all<FileRow>()).results ?? []
  const stored = (await db.prepare('SELECT at, type, detail FROM sale_events WHERE sale_id = ?1 ORDER BY id DESC LIMIT 200').bind(id).all<{ at: string; type: string; detail: string }>()).results ?? []
  // older "created" events named the license with its template version ("Beat (Lease v2)"): shown without it. The
  // stored row is left as it was (display only)
  const events = stored.map((e) => (e.type === 'created' && e.detail ? { ...e, detail: hideLicenseVersion(e.detail) } : e))
  const items = await itemsOf(db, sale)
  // preview_url: an admin-only (cookie-checked) thumbnail of image artwork; never the customer's download token
  const pub = files.map(({ r2_key: _k, upload_id: _u, ...f }) => (
    void _k,
    void _u,
    { ...f, item_id: f.item_id ?? null, slot: f.slot ?? null, preview_url: canPreview(f) ? `/api/admin/sales/${id}/files/${f.id}/preview` : null }
  ))
  return json({
    sale: await view(env, db, sale, items, origin),
    items: groupFiles(items, pub).map(({ item, files }) => ({
      id: item.id,
      position: item.position,
      beat_title: item.beat_title,
      beat_ref: item.beat_ref,
      license_type: item.license_type,
      license_name: item.license_name,
      license_version: item.license_version,
      license_terms: item.license_terms,
      custom_terms: item.custom_terms,
      value_cents: item.value_cents ?? null,
      files,
    })),
    files: pub,
    events,
    config: salesConfig(env),
    ...extra,
  })
}

/* ---- handlers ---- */

/** The list's status filters. "paid" is a paid sale whose downloads are on; "revoked" a paid one switched off. */
export const FILTERS = {
  draft: "status = 'draft'",
  awaiting: "status = 'awaiting_payment'",
  paid: "status = 'paid' AND access_revoked_at IS NULL",
  revoked: "status = 'paid' AND access_revoked_at IS NOT NULL",
  closed: "status IN ('cancelled','refunded','disputed')",
} as const
type Filter = keyof typeof FILTERS
const isFilter = (v: string): v is Filter => Object.hasOwn(FILTERS, v)

function filterOf(row: { status: string; rv: number }): Filter {
  if (row.status === 'draft') return 'draft'
  if (row.status === 'awaiting_payment') return 'awaiting'
  if (row.status === 'paid') return row.rv ? 'revoked' : 'paid'
  return 'closed'
}

async function list(env: Env, db: D1Database, url: URL) {
  const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100)
  const rawStatus = (url.searchParams.get('status') ?? '').trim()
  if (rawStatus && rawStatus !== 'all' && !isFilter(rawStatus)) return bad(`unknown filter. use one of: all, ${Object.keys(FILTERS).join(', ')}.`, 400)
  const status: Filter | null = isFilter(rawStatus) ? rawStatus : null
  const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
  // an order number finds its sale: KST-123 by its stored number, an older K- / KS-XXXXXXXX by the sale id
  const oq = orderQuery(q)
  const kst = oq && 'kst' in oq ? oq.kst : '-'
  const code = oq && 'code' in oq ? `s_${oq.code}%` : '-'
  const base = "customer_name LIKE ?1 ESCAPE '\\' OR customer_email LIKE ?1 ESCAPE '\\' OR beat_title LIKE ?1 ESCAPE '\\' OR id LIKE ?2"
  const more = "OR id IN (SELECT sale_id FROM sale_items WHERE beat_title LIKE ?1 ESCAPE '\\')"
  const items = '(SELECT COUNT(*) FROM sale_items i WHERE i.sale_id = sales.id) AS item_count'
  // the first beat's cover art (display only): a ready jpg / png the admin preview route can show
  const art = `f.sale_id = sales.id AND f.kind = 'artwork' AND f.status = 'ready' AND f.content_type IN ('image/jpeg','image/png') AND f.size > 0 AND f.size <= ${PREVIEW_MAX}`
  const coverNew = `(SELECT f.id FROM sale_files f LEFT JOIN sale_items i ON i.id = f.item_id WHERE ${art} ORDER BY COALESCE(i.position, 1), f.created_at DESC LIMIT 1) AS cover_id`
  const coverOld = `(SELECT f.id FROM sale_files f WHERE ${art} ORDER BY f.created_at DESC LIMIT 1) AS cover_id`
  // newest schema first; a database without migration 0006 (order_no) or 0005 (sale_items) falls back a step
  const tiers = [
    { where: q ? `${base} ${more} OR order_no = ?3` : '', cols: `${items}, ${coverNew}` },
    { where: q ? `${base} ${more}` : '', cols: `${items}, ${coverNew}` },
    { where: q ? base : '', cols: coverOld },
  ]
  const filter = status ? FILTERS[status] : ''
  const whereOf = (w: string, f: string) => [w && `(${w})`, f && `(${f})`].filter(Boolean).join(' AND ') || '1 = 1'
  type Row = SaleRow & { item_count?: number; cover_id?: string | null }
  let results: Row[] = []
  let counts: { status: string; rv: number; n: number }[] = []
  for (const [n, t] of tiers.entries()) {
    const binds = q ? [like, code, ...(t.where.includes('?3') ? [kst] : [])] : []
    const run = <T,>(sql: string) => {
      const stmt = db.prepare(sql)
      return (binds.length ? stmt.bind(...binds) : stmt).all<T>()
    }
    try {
      ;[results, counts] = await Promise.all([
        run<Row>(`SELECT *, ${t.cols} FROM sales WHERE ${whereOf(t.where, filter)} ORDER BY created_at DESC LIMIT 200`).then((r) => r.results ?? []),
        run<{ status: string; rv: number; n: number }>(
          `SELECT status, (access_revoked_at IS NOT NULL) AS rv, COUNT(*) AS n FROM sales WHERE ${whereOf(t.where, '')} GROUP BY status, rv`,
        ).then((r) => r.results ?? []),
      ])
      break
    } catch (e) {
      if (!isMissingSchema(e) || n === tiers.length - 1) throw e
    }
  }
  // how many sales each filter holds (within the search, if any), so the filter row can show it
  const totals: Record<Filter | 'all', number> = { all: 0, draft: 0, awaiting: 0, paid: 0, revoked: 0, closed: 0 }
  for (const c of counts) {
    totals[filterOf(c)] += Number(c.n)
    totals.all += Number(c.n)
  }
  return json({
    config: salesConfig(env),
    status: status ?? 'all',
    counts: totals,
    sales: results.map((s) => ({
      id: s.id,
      order: orderFor(s),
      created_at: s.created_at,
      customer_name: s.customer_name,
      customer_email: s.customer_email,
      beat_title: s.beat_title,
      beats: Math.max(1, s.item_count ?? 1),
      license_name: s.license_name,
      amount: money(s.amount_cents, s.currency),
      paid_text: paidText(s),
      method_label: methodLabel(s),
      status: s.status,
      access: accessOf(s),
      filter: filterOf({ status: s.status, rv: s.access_revoked_at ? 1 : 0 }),
      cover_url: s.cover_id ? `/api/admin/sales/${s.id}/files/${s.cover_id}/preview` : null,
    })),
  })
}

/** "Other" needs a short name for the payment ("Service"); every other method has none. */
function paymentLabel(method: unknown, raw: unknown): { label: string; error?: string } {
  if (method !== 'other') return { label: '' }
  const label = (typeof raw === 'string' ? raw : '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (!label) return { label, error: 'name the payment (e.g. Service).' }
  if (label.length > PAYMENT_LABEL_MAX) return { label, error: `max ${PAYMENT_LABEL_MAX} characters.` }
  return { label }
}

type ItemInput = { title: string; ref: string; type: string; custom: string; value: number | null }

type Money = { method: Method; cents: number; omitted: boolean; label: string }

/**
 * Amount + method + Other label, one rule for a new sale and for editing a draft. The amount is optional: blank = no
 * amount stated (stored as 0 + amount_omitted); "0" = an explicit $0. Stripe needs at least $0.50; free is 0.
 */
function readMoney(b: Record<string, unknown>, errors: Record<string, string>): Money | null {
  const method = b.payment_method
  const rawAmount = typeof b.amount === 'number' ? String(b.amount) : typeof b.amount === 'string' ? b.amount.trim() : ''
  const omitted = rawAmount === '' && b.amount !== 0
  const cents = omitted ? 0 : toCents(rawAmount)
  const label = paymentLabel(method, b.payment_label)
  if (!isMethod(method)) errors.payment_method = 'pick a payment method.'
  if (label.error) errors.payment_label = label.error
  if (/^-/.test(rawAmount)) errors.amount = "the amount can't be negative."
  else if (cents === null || cents > 100_000_00) errors.amount = 'enter an amount like 50 or 49.99, or leave it blank.'
  else if (method === 'free' && cents !== 0) errors.amount = 'a free sale is 0 (or leave the amount blank).'
  else if (method === 'stripe' && (omitted || cents < 50)) errors.amount = 'stripe needs an amount of at least $0.50. for a $0 or unpriced sale, pick another method (other, zelle, venmo, apple pay).'
  if (!isMethod(method) || cents === null || errors.amount || errors.payment_label) return null
  return { method, cents, omitted: omitted && method !== 'free', label: label.label }
}

/** A blank amount needs migration 0007 (amount_omitted); without it, say so instead of failing on the column. */
async function omittedUnsupported(db: D1Database): Promise<boolean> {
  return db.prepare('SELECT amount_omitted FROM sales LIMIT 0').all().then(() => false, (e) => isMissingSchema(e))
}

async function create(env: Env, db: D1Database, request: Request, origin: string) {
  const b = await body(request)
  if (b instanceof Response) return b
  const errors: Record<string, string> = {}
  const name = str(b.customer_name, 120).replace(/[\r\n]+/g, ' ')
  const email = str(b.customer_email, 254)
  const notes = typeof b.notes === 'string' ? b.notes.replace(/\r\n/g, '\n') : ''

  // several beats ({items: [...]}) or the older single-beat fields
  const multi = Array.isArray(b.items)
  const rawItems: Record<string, unknown>[] = multi ? (b.items as unknown[]).map((x) => (x && typeof x === 'object' ? (x as Record<string, unknown>) : {})) : [b]
  if (multi && !rawItems.length) errors.items = 'add a beat.'
  if (rawItems.length > MAX_ITEMS) errors.items = `max ${MAX_ITEMS} beats per sale.`
  const items: ItemInput[] = rawItems.slice(0, MAX_ITEMS).map((r, i) => {
    const at = (f: string) => (multi ? `items.${i}.${f}` : f)
    const title = str(r.beat_title, 160).replace(/[\r\n]+/g, ' ')
    const ref = str(r.beat_ref, 80)
    const type = r.license_type
    const custom = cleanTerms(r.custom_terms)
    if (!title || title.length > 160) errors[at('beat_title')] = 'beat title is required (max 160).'
    if (ref.length > 80) errors[at('beat_ref')] = 'max 80 characters.'
    if (!isLicenseType(type)) errors[at('license_type')] = 'pick a license.'
    if (custom.length > CUSTOM_TERMS_MAX) errors[at('custom_terms')] = 'max 20,000 characters.'
    else if ((type === 'custom' || type === 'sync') && !custom.trim()) errors[at('custom_terms')] = `a ${type} license needs custom terms (the deal, in words).`
    const value = readValuePrice(r.value_price)
    if (value.error) errors[at('value_price')] = value.error
    return { title, ref, type: String(type), custom, value: value.cents }
  })

  if (!name || name.length > 120) errors.customer_name = 'name is required (max 120).'
  if (!email || email.length > 254 || !EMAIL_RE.test(email) || /[\r\n,;<>]/.test(email)) errors.customer_email = 'enter a valid email.'
  if (notes.length > 5000) errors.notes = 'max 5,000 characters.'
  const money_ = readMoney(b, errors)
  if (Object.keys(errors).length || !money_) return bad('invalid', 422, { fields: errors })
  const { method, cents, omitted, label } = money_
  if (omitted && (await omittedUnsupported(db))) return bad('apply migrations/0007_optional_amount.sql to leave the amount blank (or enter one).', 503)
  if (items.some((it) => it.value !== null) && (await valueUnsupported(db))) return bad('apply migrations/0009_item_value_price.sql to save a value price (or leave it blank).', 503)

  const id = newId('s_')
  const at = nowIso()
  // a KST- number no sale has yet (see withOrderNumber: unique index + retry on collision)
  const r = await withOrderNumber(
    async () => ((await db.prepare('SELECT order_no FROM sales WHERE order_no IS NOT NULL').all<{ order_no: string }>()).results ?? []).map((x) => x.order_no),
    (order) => insertSale(env, db, origin, { id, at, order, name, email, method, cents, omitted, label, notes, items }),
  )
  if ('exhausted' in r) return bad('every order number (KST-100 to KST-999) is used: the order number format needs more digits.', 503)
  return r.value
}

type NewSale = {
  id: string
  at: string
  order: string
  name: string
  email: string
  method: string
  cents: number
  omitted: boolean
  label: string
  notes: string
  items: ItemInput[]
}

/** Runs inside insertSale once the sale and its beats exist (duplicate: copy the files onto the new beats). */
type AfterInsert = (rows: { id: string; position: number }[]) => Promise<Record<string, unknown> | void>

async function insertSale(env: Env, db: D1Database, origin: string, s: NewSale, after?: AfterInsert) {
  const { id, at, order, name, email, method, cents, notes, items } = s
  const money_ = { payment_method: method, payment_label: s.label, amount_cents: cents, amount_omitted: s.omitted ? 1 : 0 }
  const amount = feeText(money_, items.length)
  const rows = await Promise.all(
    items.map(async (it, i) => {
      const tpl = await readTemplate(db, it.type as Parameters<typeof readTemplate>[1])
      return {
        id: newId('i_'),
        position: i + 1,
        ...it,
        key: beatKey(it.title, it.ref),
        tpl,
        terms: fillTemplate(tpl.body, { customer: name, beat: it.title, date: longDate(at), amount, order }),
      }
    }),
  )
  const head = rows[0]
  // value_cents only when a beat has one: a blank form still saves on a database without migration 0009
  const valued = rows.some((r) => r.value !== null)
  // the first beat is also copied onto the sale row, so the list and older code read it as before
  await db.batch([
    db
      .prepare(
        `INSERT INTO sales (id, created_at, updated_at, customer_name, customer_email, beat_title, beat_ref, beat_key, license_type, license_name, license_version,
          license_terms, custom_terms, notes, amount_cents, currency, payment_method, payment_label, order_no, status${s.omitted ? ', amount_omitted' : ''})
         VALUES (?1, ?2, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, 'usd', ?15, ?16, ?17, 'draft'${s.omitted ? ', 1' : ''})`,
      )
      .bind(id, at, name, email, head.title, head.ref || null, head.key, head.type, head.tpl.name, head.tpl.version, head.terms, head.custom, notes, cents, method, s.label, order),
    ...rows.map((r) =>
      db
        .prepare(
          `INSERT INTO sale_items (id, sale_id, position, beat_title, beat_ref, beat_key, license_type, license_name, license_version, license_terms, custom_terms, created_at${valued ? ', value_cents' : ''})
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12${valued ? ', ?13' : ''})`,
        )
        .bind(...[r.id, id, r.position, r.title, r.ref || null, r.key, r.type, r.tpl.name, r.tpl.version, r.terms, r.custom, at, ...(valued ? [r.value] : [])]),
    ),
  ])
  const shown = paidText(money_)
  const pay = shown === 'Free' ? 'free' : (shown ?? `no amount · ${methodLabel({ payment_method: method })}`)
  await logEvent(db, id, 'created', `${order} · ${rows.map((r) => `${r.title} (${r.tpl.name})`).join(', ')} · ${pay}`)
  const extra = (after ? await after(rows) : undefined) ?? {}

  const warnings: string[] = []
  for (const r of rows) {
    const exclusives = await exclusiveConflicts(db, r.key, id)
    if (!exclusives.length) continue
    const list = exclusives.map((c) => `${orderFor(c)} (${c.customer_name}, ${c.status.replace('_', ' ')})`).join(', ')
    const which = rows.length > 1 ? `"${r.title}"` : 'this beat'
    warnings.push(r.type === 'exclusive' ? `${which} already has an exclusive sale: ${list}. check before selling it again.` : `${which} was sold as an exclusive: ${list}.`)
    await logEvent(db, id, 'warning', warnings[warnings.length - 1])
  }
  const excl = rows.filter((r) => r.type === 'exclusive')
  if (excl.length) warnings.push(`exclusive: once paid, take ${rows.length > 1 ? excl.map((r) => `"${r.title}"`).join(', ') : 'this beat'} down from BeatStars.`)
  return detail(env, db, id, origin, { created: true, warnings, ...extra })
}

async function patch(env: Env, db: D1Database, request: Request, sale: SaleRow, origin: string) {
  const b = await body(request)
  if (b instanceof Response) return b
  const sets: string[] = []
  const vals: unknown[] = []
  if ('customer_email' in b) {
    const email = str(b.customer_email, 254)
    if (!email || !EMAIL_RE.test(email) || /[\r\n,;<>]/.test(email)) return bad('invalid', 422, { fields: { customer_email: 'enter a valid email.' } })
    if (email !== sale.customer_email) {
      sets.push('customer_email = ?')
      vals.push(email)
      await logEvent(db, sale.id, 'email_changed', `${sale.customer_email} -> ${email}`)
    }
  }
  if ('notes' in b) {
    const notes = typeof b.notes === 'string' ? b.notes.replace(/\r\n/g, '\n') : ''
    if (notes.length > 5000) return bad('invalid', 422, { fields: { notes: 'max 5,000 characters.' } })
    sets.push('notes = ?')
    vals.push(notes)
  }
  if ('custom_terms' in b) {
    const err = await saveCustomTerms(db, sale, b.custom_terms)
    if (err) return err
  }
  if ('value_price' in b) {
    const err = await saveValuePrices(db, sale, b.value_price)
    if (err) return err
  }
  if ('amount' in b || 'payment_method' in b || 'payment_label' in b) {
    const err = await savePayment(db, sale, b)
    if (err) return err
  }
  if (sets.length) {
    sets.push('updated_at = ?')
    vals.push(nowIso(), sale.id)
    await db.prepare(`UPDATE sales SET ${sets.join(', ')} WHERE id = ?`).bind(...vals).run()
  }
  return detail(env, db, sale.id, origin)
}

/**
 * Edit a draft's amount, payment method and Other label: {amount, payment_method, payment_label} (all three are read
 * together, with the same rules as a new sale; a missing one keeps the sale's own). Draft only: once a Stripe link
 * exists the customer may be paying it, and once paid the receipt and license are out. The license copy states the
 * fee, so each beat's "Fee: X." sentence is restated to match (added when an amount appears, dropped when it goes).
 */
async function savePayment(db: D1Database, sale: SaleRow, b: Record<string, unknown>): Promise<Response | null> {
  if (sale.status !== 'draft')
    return bad(
      sale.status === 'awaiting_payment'
        ? 'the stripe link is already out: cancel this sale and make a new one to change the amount or method.'
        : `the amount and method are locked (this sale is ${sale.status.replace('_', ' ')}).`,
      409,
    )
  const cur = {
    amount: sale.amount_omitted ? '' : (sale.amount_cents / 100).toFixed(2),
    payment_method: sale.payment_method,
    payment_label: sale.payment_label ?? '',
  }
  const errors: Record<string, string> = {}
  const next = readMoney({ ...cur, ...pick(b, ['amount', 'payment_method', 'payment_label']) }, errors)
  if (!next) return bad('invalid', 422, { fields: errors })
  if (next.omitted && (await omittedUnsupported(db))) return bad('apply migrations/0007_optional_amount.sql to leave the amount blank (or enter one).', 503)
  const withLabel = 'payment_label' in sale
  if (!withLabel && next.label) return bad('apply migrations/0005_sale_items.sql to name an "other" payment.', 503)
  const before = { payment_method: sale.payment_method, payment_label: sale.payment_label ?? '', amount_cents: sale.amount_cents, amount_omitted: sale.amount_omitted ? 1 : 0 }
  const after = { payment_method: next.method, payment_label: next.label, amount_cents: next.cents, amount_omitted: next.omitted ? 1 : 0 }
  if (JSON.stringify(before) === JSON.stringify(after)) return null

  const items = await storedItems(db, sale.id)
  const count = Math.max(1, items.length)
  const restate = (t: string) => restateFee(t, feeText(before, count), feeText(after, count))
  const at = nowIso()
  const cols = ['payment_method = ?1', 'amount_cents = ?2', 'license_terms = ?3', 'updated_at = ?4', ...(withLabel ? ['payment_label = ?6'] : []), ...('amount_omitted' in sale ? ['amount_omitted = ?7'] : [])]
  await db.batch([
    db
      .prepare(`UPDATE sales SET ${cols.join(', ')} WHERE id = ?5 AND status = 'draft'`)
      .bind(next.method, next.cents, restate(sale.license_terms), at, sale.id, next.label, after.amount_omitted),
    ...items.map((it) => db.prepare('UPDATE sale_items SET license_terms = ?1 WHERE id = ?2').bind(restate(it.license_terms), it.id)),
  ])
  const shown = (m: typeof before) => {
    const p = paidText(m)
    return p === 'Free' ? 'free' : (p ?? `no amount · ${methodLabel(m)}`)
  }
  await logEvent(db, sale.id, 'payment_edited', `${shown(before)} -> ${shown(after)}`)
  return null
}

const pick = (b: Record<string, unknown>, keys: string[]) => Object.fromEntries(keys.filter((k) => k in b).map((k) => [k, b[k]]))

/**
 * Edit or clear a beat's custom terms: {<item id>: text}. Only before the customer has the license (draft or
 * awaiting payment); after that the delivered license must not change under them. Empty = the standard license alone.
 * A custom or sync license can't be emptied: those licenses point at the custom terms for the deal itself.
 */
async function saveCustomTerms(db: D1Database, sale: SaleRow, raw: unknown): Promise<Response | null> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return bad('invalid', 422, { fields: { custom_terms: 'expected {item id: text}.' } })
  if (sale.status !== 'draft' && sale.status !== 'awaiting_payment')
    return bad(`custom terms are locked once the license is delivered (this sale is ${sale.status.replace('_', ' ')}).`, 409)
  const items = await itemsOf(db, sale)
  const changes: { item: ItemRow; text: string }[] = []
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    const item = items.find((i) => i.id === id)
    if (!item) return bad('invalid', 422, { fields: { custom_terms: 'unknown beat.' } })
    if (typeof v !== 'string') return bad('invalid', 422, { fields: { [`custom_terms.${id}`]: 'text expected.' } })
    const text = cleanTerms(v)
    if (text.length > CUSTOM_TERMS_MAX) return bad('invalid', 422, { fields: { [`custom_terms.${id}`]: 'max 20,000 characters.' } })
    if ((item.license_type === 'custom' || item.license_type === 'sync') && !text.trim())
      return bad('invalid', 422, { fields: { [`custom_terms.${id}`]: `a ${item.license_type} license needs custom terms (the deal, in words).` } })
    if (text !== item.custom_terms) changes.push({ item, text })
  }
  const first = items[0]
  for (const { item, text } of changes) {
    // a beat row (migration 0005), and the sale row too when it is the first beat (the sale row mirrors beat 1)
    if (item.id !== 'main') await db.prepare('UPDATE sale_items SET custom_terms = ?1 WHERE id = ?2 AND sale_id = ?3').bind(text, item.id, sale.id).run()
    if (item.id === 'main' || item.id === first?.id) await db.prepare('UPDATE sales SET custom_terms = ?1, updated_at = ?2 WHERE id = ?3').bind(text, nowIso(), sale.id).run()
    await logEvent(db, sale.id, 'custom_terms', `${item.beat_title}: ${text ? `${item.custom_terms ? 'edited' : 'added'} (${text.length} chars)` : 'cleared'}`)
  }
  return null
}

/**
 * Set or clear beats' value prices: {<item id>: "250" | ""}. Display only (the receipt line), so it never touches the
 * amount, payment, downloads or license copy. Editable until the receipt goes out (draft or awaiting payment); a
 * beat from before multi-beat sales ("main") has no row to hold it.
 */
async function saveValuePrices(db: D1Database, sale: SaleRow, raw: unknown): Promise<Response | null> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return bad('invalid', 422, { fields: { value_price: 'expected {item id: amount}.' } })
  if (sale.status !== 'draft' && sale.status !== 'awaiting_payment')
    return bad(`the value price is locked once the receipt is sent (this sale is ${sale.status.replace('_', ' ')}).`, 409)
  const items = await itemsOf(db, sale)
  const changes: { item: ItemRow; cents: number | null }[] = []
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    const item = items.find((i) => i.id === id)
    if (!item || item.id === 'main') return bad('invalid', 422, { fields: { value_price: 'unknown beat.' } })
    const value = readValuePrice(v)
    if (value.error) return bad('invalid', 422, { fields: { [`value_price.${id}`]: value.error } })
    if (value.cents !== (item.value_cents ?? null)) changes.push({ item, cents: value.cents })
  }
  if (changes.some((c) => c.cents !== null) && (await valueUnsupported(db))) return bad('apply migrations/0009_item_value_price.sql to save a value price.', 503)
  for (const { item, cents } of changes) {
    await db.prepare('UPDATE sale_items SET value_cents = ?1 WHERE id = ?2 AND sale_id = ?3').bind(cents, item.id, sale.id).run()
    await logEvent(db, sale.id, 'value_price', `${item.beat_title}: ${cents === null ? 'value price cleared' : `value price ${money(cents, sale.currency)}`}`)
  }
  if (changes.length) await db.prepare('UPDATE sales SET updated_at = ?1 WHERE id = ?2').bind(nowIso(), sale.id).run()
  return null
}

/**
 * No file slot is required: a sale can go out with any mix of mp3 / stems, or with none (artwork is a cover, never a file) (the customer
 * still gets the download page with their license as .txt and .pdf). A beat with no files at all is the one case
 * that needs the admin to say so (`no_files: true`), so an empty send is never an accident. Returns the
 * question to ask, or null when every beat has at least one file or the admin already confirmed.
 */
async function unconfirmedEmpty(db: D1Database, sale: SaleRow, confirmed: unknown): Promise<string | null> {
  if (confirmed === true) return null
  const items = await itemsOf(db, sale)
  // cover art doesn't count: a beat with only artwork goes out as its license (with the cover shown)
  const empty = groupFiles(items, (await readyFiles(db, sale.id)).filter(isDeliverable)).filter((g) => !g.files.length).map((g) => g.item.beat_title)
  if (!empty.length) return null
  return items.length > 1 && empty.length < items.length
    ? `no files on ${empty.map((t) => `"${t}"`).join(', ')}: those beats go out as license only. send anyway?`
    : 'no files uploaded: the customer gets the license only. send anyway?'
}

const noFiles = (question: string) => bad(question, 409, { code: 'no_files' })

function needsDelivery(env: Env): string | null {
  if (!env.DELIVERIES_BUCKET) return 'file storage not connected (DELIVERIES_BUCKET binding missing).'
  if (!env.DELIVERY_LINK_SECRET || env.DELIVERY_LINK_SECRET.length < 32) return 'download links are off (DELIVERY_LINK_SECRET missing or shorter than 32 characters).'
  return null
}

async function deactivateLink(env: Env, db: D1Database, sale: SaleRow): Promise<string | null> {
  if (!sale.stripe_link_id) return null
  try {
    await stripe(env, 'POST', `/v1/payment_links/${encodeURIComponent(sale.stripe_link_id)}`, { active: 'false' })
    await logEvent(db, sale.id, 'stripe_link_deactivated', sale.stripe_link_id)
    return null
  } catch (e) {
    return e instanceof Error ? e.message : String(e)
  }
}

async function recordPayment(env: Env, db: D1Database, request: Request, sale: SaleRow, origin: string) {
  const b = await body(request)
  if (b instanceof Response) return b
  const method = b.method ?? sale.payment_method
  const ref = str(b.payment_ref, 200)
  const label = paymentLabel(method, b.payment_label ?? (method === sale.payment_method ? sale.payment_label : ''))
  if (label.error) return bad('invalid', 422, { fields: { payment_label: label.error } })
  if (!isManual(method)) return bad('pick a manual method: free, apple pay, zelle, venmo or other. stripe payments are recorded by stripe.', 422)
  if (method === 'free' && sale.amount_cents !== 0) return bad(`this sale is ${money(sale.amount_cents)}, not free. cancel it and make a free one instead.`, 422)
  if (sale.status !== 'draft' && sale.status !== 'awaiting_payment') return bad(`can't record a payment on a ${sale.status.replace('_', ' ')} sale.`, 409)
  const missing = needsDelivery(env)
  if (missing) return bad(missing, 503)
  const empty = await unconfirmedEmpty(db, sale, b.no_files)
  if (empty) return noFiles(empty)

  // a pending stripe link must be switched off first, or the customer could still pay it
  if (sale.status === 'awaiting_payment' && sale.stripe_link_id) {
    const err = await deactivateLink(env, db, sale)
    if (err) return bad(`couldn't switch off the stripe link, so nothing was changed: ${err}`, 502)
  }

  const at = nowIso()
  // payment_label only exists after migration 0005; a sale without it can't be given a label
  const withLabel = 'payment_label' in sale
  if (!withLabel && label.label) return bad('apply migrations/0005_sale_items.sql to name an "other" payment.', 503)
  const r = await db
    .prepare(
      `UPDATE sales SET status = 'paid', paid_at = ?1, payment_method = ?2, payment_ref = ?3, updated_at = ?1${withLabel ? ', payment_label = ?5' : ''} WHERE id = ?4 AND status IN ('draft','awaiting_payment')`,
    )
    .bind(...[at, method, ref, sale.id, ...(withLabel ? [label.label] : [])])
    .run()
  if (!r.meta.changes) return bad('this sale changed at the same time. reload it.', 409)
  // the license copy states the fee from when the sale was made; if the method / label recorded now words it
  // differently (e.g. a $0 sale recorded as Other "Forearm Tattoo"), restate it so the license matches the receipt
  const items = await storedItems(db, sale.id)
  const before = feeText(sale, Math.max(1, items.length))
  const after = feeText({ ...sale, payment_method: method, payment_label: label.label }, Math.max(1, items.length))
  if (before && after && before !== after) {
    const swap = (t: string) => t.split(`Fee: ${before}.`).join(`Fee: ${after}.`)
    await db.batch([
      db.prepare('UPDATE sales SET license_terms = ?1 WHERE id = ?2').bind(swap(sale.license_terms), sale.id),
      ...items.map((it) => db.prepare('UPDATE sale_items SET license_terms = ?1 WHERE id = ?2').bind(swap(it.license_terms), it.id)),
    ])
  }
  await logEvent(db, sale.id, 'paid', `${paidText({ ...sale, payment_method: method, payment_label: label.label }) ?? `no amount · ${methodLabel({ payment_method: method })}`}${ref ? ` · ref ${ref}` : ''} (recorded by admin)`)
  await issueToken(db, env.DELIVERY_LINK_SECRET!, { id: sale.id, token_version: sale.token_version })
  await logEvent(db, sale.id, 'link_created')
  const sent = await sendDelivery(env, db, sale.id, origin, 'delivery')
  return detail(env, db, sale.id, origin, { email: { sent: sent.ok, error: sent.error } })
}

async function stripeLink(env: Env, db: D1Database, request: Request, sale: SaleRow, origin: string) {
  const b = await body(request)
  if (b instanceof Response) return b
  if (sale.status !== 'draft') return bad(`a stripe link can only be made for a draft sale (this one is ${sale.status.replace('_', ' ')}).`, 409)
  if (sale.payment_method !== 'stripe') return bad('this sale is set to a manual payment method. record the payment instead.', 409)
  // never a $0 or unpriced checkout: stripe can't take it, and a "pay $0" page would just confuse the customer
  if (sale.amount_omitted || sale.amount_cents < 50) return bad(`this sale has ${sale.amount_omitted ? 'no amount' : `an amount of ${money(sale.amount_cents, sale.currency)}`}: stripe can't take that, so no link was made. record the payment with another method (other, zelle, venmo, apple pay) to send it.`, 409, { code: 'no_amount' })
  if (!env.STRIPE_SECRET_KEY) return bad('stripe is not connected (STRIPE_SECRET_KEY missing).', 503)
  if (!env.STRIPE_WEBHOOK_SECRET) return bad('stripe payments can’t be confirmed yet (STRIPE_WEBHOOK_SECRET missing), so no link was made.', 503)
  const missing = needsDelivery(env)
  if (missing) return bad(missing, 503)
  const empty = await unconfirmedEmpty(db, sale, b.no_files)
  if (empty) return noFiles(empty.replace('send anyway?', 'make the link anyway?'))
  const items = await storedItems(db, sale.id)

  // the product image: the beat's cover only if it is already public (the site's catalog artwork). Delivered artwork
  // stays private: its address only works for a paid sale, and nothing is made public for Stripe.
  let images: string[] = []
  try {
    const { beats } = await getCatalog(env, (p) => void p.catch(() => {}), origin)
    images = publicArtwork(beats, items.length ? items : [{ beat_title: sale.beat_title, beat_ref: sale.beat_ref }])
  } catch {
    images = [] // no catalog: the product just has no image
  }
  const order = orderFor(sale)

  try {
    // what the customer sees on Stripe: the beat(s) and license(s), no order number. The order and sale stay linked
    // in metadata (product, price, link, payment), which the webhook and reconciliation read.
    const product = await stripe<{ id: string }>(
      env,
      'POST',
      '/v1/products',
      {
        name: (items.length > 1
          ? `${items.length} beats: ${items.map((i) => `${i.beat_title} (${i.license_name})`).join(', ')}`
          : `${sale.beat_title} · ${sale.license_name} license`
        ).slice(0, 250),
        ...Object.fromEntries(images.map((u, i) => [`images[${i}]`, u])),
        'metadata[sale_id]': sale.id,
        'metadata[order]': order,
        ...koastParams('metadata'),
      },
      `koast-sale-${sale.id}-product`,
    )
    const price = await stripe<{ id: string }>(
      env,
      'POST',
      '/v1/prices',
      {
        currency: sale.currency,
        unit_amount: String(sale.amount_cents),
        product: product.id,
        'metadata[sale_id]': sale.id,
        'metadata[order]': order,
        ...koastParams('metadata'),
      },
      `koast-sale-${sale.id}-price`,
    )
    const link = await stripe<{ id: string; url: string }>(
      env,
      'POST',
      '/v1/payment_links',
      {
        'line_items[0][price]': price.id,
        'line_items[0][quantity]': '1',
        'restrictions[completed_sessions][limit]': '1',
        'metadata[sale_id]': sale.id,
        'metadata[order]': order,
        ...koastParams('metadata'),
        'payment_intent_data[metadata][sale_id]': sale.id,
        'payment_intent_data[metadata][order]': order,
        ...koastParams('payment_intent_data[metadata]'),
        'after_completion[type]': 'hosted_confirmation',
        'after_completion[hosted_confirmation][custom_message]': 'thanks. once the payment clears, your download link is emailed to you.',
      },
      `koast-sale-${sale.id}-link`,
    )
    const r = await db
      .prepare("UPDATE sales SET status = 'awaiting_payment', stripe_price_id = ?1, stripe_link_id = ?2, stripe_link_url = ?3, updated_at = ?4 WHERE id = ?5 AND status = 'draft'")
      .bind(price.id, link.id, link.url, nowIso(), sale.id)
      .run()
    if (!r.meta.changes) return bad('this sale changed at the same time. reload it.', 409)
    await logEvent(db, sale.id, 'stripe_link_created', link.id)
  } catch (e) {
    const msg = e instanceof StripeError ? e.message : `stripe link failed: ${String(e).slice(0, 200)}`
    await logEvent(db, sale.id, 'stripe_error', msg)
    return bad(msg, 502)
  }
  return detail(env, db, sale.id, origin)
}

async function resend(env: Env, db: D1Database, sale: SaleRow, origin: string) {
  if (!isOpen(sale)) return bad(sale.status === 'paid' ? 'access is revoked. make a new link first.' : 'only paid sales can be resent.', 409)
  const missing = needsDelivery(env)
  if (missing) return bad(missing, 503)
  const sent = await sendDelivery(env, db, sale.id, origin, 'resend')
  return detail(env, db, sale.id, origin, { email: { sent: sent.ok, error: sent.error } })
}

async function newLink(env: Env, db: D1Database, sale: SaleRow, origin: string) {
  if (sale.status !== 'paid') return bad('only paid sales have a download link.', 409)
  const missing = needsDelivery(env)
  if (missing) return bad(missing, 503)
  await issueToken(db, env.DELIVERY_LINK_SECRET!, sale)
  await logEvent(db, sale.id, 'new_link', 'old link stopped working')
  return detail(env, db, sale.id, origin)
}

async function revoke(env: Env, db: D1Database, sale: SaleRow, origin: string) {
  if (sale.status !== 'paid' || sale.access_revoked_at) return bad('nothing to revoke.', 409)
  await db.prepare('UPDATE sales SET access_revoked_at = ?1, updated_at = ?1 WHERE id = ?2').bind(nowIso(), sale.id).run()
  await logEvent(db, sale.id, 'revoked', 'downloads stopped')
  return detail(env, db, sale.id, origin)
}

async function cancel(env: Env, db: D1Database, sale: SaleRow, origin: string) {
  if (sale.status === 'cancelled' || sale.status === 'refunded') return bad(`already ${sale.status}.`, 409)
  if (sale.status === 'awaiting_payment' && sale.stripe_link_id) {
    const err = await deactivateLink(env, db, sale)
    if (err) return bad(`couldn't switch off the stripe link, so the sale was not cancelled: ${err}`, 502)
  }
  const at = nowIso()
  await db.prepare("UPDATE sales SET status = 'cancelled', closed_at = ?1, updated_at = ?1 WHERE id = ?2").bind(at, sale.id).run()
  await logEvent(db, sale.id, 'cancelled', sale.status === 'paid' ? 'downloads stopped. no money was moved: refund it yourself if needed.' : '')
  return detail(env, db, sale.id, origin)
}

/* ---- duplicate / delete ---- */

/**
 * A new draft for a repeat customer, copied from any sale: the customer, every beat (title, BeatStars id, license
 * type, custom terms, value price) and the payment details (method, amount or none, Other label). The license text is
 * filled again for the new order number and date (it names them). Nothing of the original's progress comes along: no
 * payment reference, Stripe link or session, paid / sent / closed time, email history, download token or timeline;
 * private notes stay on the original. Files are left out unless include_files is true; then each ready file gets its
 * own row on the matching new beat, pointing at the same stored object (no copy is made). Deleting either sale keeps
 * an object the other still uses (releaseSaleFiles / sharedCount). The original is not changed at all.
 */
async function duplicate(env: Env, db: D1Database, request: Request, sale: SaleRow, origin: string) {
  const b = await body(request)
  if (b instanceof Response) return b
  const include = b.include_files === true
  const source = await itemsOf(db, sale)
  const items: ItemInput[] = source.map((it) => ({
    title: it.beat_title,
    ref: it.beat_ref ?? '',
    type: it.license_type,
    custom: it.custom_terms ?? '',
    value: typeof it.value_cents === 'number' ? it.value_cents : null,
  }))
  if (items.some((it) => !isLicenseType(it.type))) return bad('this sale has a license type that no longer exists, so it can’t be copied.', 409)
  if (items.some((it) => it.value !== null) && (await valueUnsupported(db))) return bad('apply migrations/0009_item_value_price.sql to copy a value price.', 503)
  const omitted = !!sale.amount_omitted
  if (omitted && (await omittedUnsupported(db))) return bad('apply migrations/0007_optional_amount.sql to copy a sale with no amount.', 503)
  const files = include ? ((await db.prepare("SELECT * FROM sale_files WHERE sale_id = ?1 AND status = 'ready' ORDER BY created_at, id").bind(sale.id).all<FileRow>()).results ?? []) : []
  const from = orderFor(sale)
  // which source beat a file is on (older files with no beat belong to the first), so it lands on the same new beat
  const indexOf = (f: FileRow) => Math.max(0, f.item_id ? source.findIndex((it) => it.id === f.item_id) : 0)

  const id = newId('s_')
  const at = nowIso()
  const r = await withOrderNumber(
    async () => ((await db.prepare('SELECT order_no FROM sales WHERE order_no IS NOT NULL').all<{ order_no: string }>()).results ?? []).map((x) => x.order_no),
    (order) =>
      insertSale(
        env,
        db,
        origin,
        { id, at, order, name: sale.customer_name, email: sale.customer_email, method: sale.payment_method, cents: sale.amount_cents, omitted, label: sale.payment_label ?? '', notes: '', items },
        async (rows) => {
          for (const f of files) {
            const target = rows[indexOf(f)] ?? rows[0]
            await db
              .prepare(
                `INSERT INTO sale_files (id, sale_id, kind, filename, ext, size, content_type, r2_key, upload_id, part_size, checked, status, created_at, downloads, item_id, slot)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, NULL, ?9, ?10, 'ready', ?11, 0, ?12, ?13)`,
              )
              .bind(newId('f_'), id, f.kind, f.filename, f.ext, f.size, f.content_type, f.r2_key, f.part_size, f.checked, at, target.id, f.slot ?? null)
              .run()
          }
          await logEvent(db, id, 'duplicated', `copied from ${from} · ${include ? `${files.length} file${files.length === 1 ? '' : 's'} included (shared with ${from})` : 'files not included'}`)
          return { duplicated_from: from, files_copied: files.length }
        },
      ),
  )
  if ('exhausted' in r) return bad('every order number (KST-100 to KST-999) is used: the order number format needs more digits.', 503)
  return r.value
}

/**
 * Deletes a sale for good: its files (from storage too, see releaseSaleFiles), beats, timeline and the sale row.
 * Server-side rules: a protected order (KST-403) is refused whatever the request says; the request must name the
 * sale's order number in `confirm`; a pending Stripe link is switched off first (or nothing is deleted). If any
 * stored object can't be removed, the sale stays (with the files that are left) and the failure is reported.
 */
async function deleteSale(env: Env, db: D1Database, request: Request, sale: SaleRow) {
  const order = orderFor(sale)
  if (isProtectedSale(sale)) return bad(`${order} is protected: it can’t be deleted.`, 403, { code: 'protected' })
  const b = await body(request)
  if (b instanceof Response) return b
  if (b.confirm !== order) return bad(`type ${order} to confirm. deleting a sale can’t be undone.`, 422, { code: 'confirm', fields: { confirm: `type ${order} to confirm.` } })
  const files = (await db.prepare('SELECT * FROM sale_files WHERE sale_id = ?1 ORDER BY created_at, id').bind(sale.id).all<FileRow>()).results ?? []
  const bucket = env.DELIVERIES_BUCKET
  if (files.length && !bucket) return bad('file storage not connected (DELIVERIES_BUCKET binding missing), so its files can’t be removed. nothing was deleted.', 503)
  if (sale.status === 'awaiting_payment' && sale.stripe_link_id) {
    const err = await deactivateLink(env, db, sale)
    if (err) return bad(`couldn't switch off the stripe link, so nothing was deleted: ${err}`, 502)
  }
  const result = await releaseSaleFiles(files, {
    othersUsing: async (key) => (await db.prepare('SELECT COUNT(*) AS n FROM sale_files WHERE r2_key = ?1 AND sale_id != ?2').bind(key, sale.id).first<{ n: number }>())?.n ?? 0,
    deleteObject: (key) => bucket!.delete(key),
    abortUpload: async (f) => {
      if (f.upload_id) await bucket!.resumeMultipartUpload(f.r2_key, f.upload_id).abort().catch(() => undefined)
    },
    dropRow: async (fid) => void (await db.prepare('DELETE FROM sale_files WHERE id = ?1').bind(fid).run()),
  })
  if (result.failed.length) {
    await logEvent(db, sale.id, 'delete_failed', `couldn't remove ${result.failed.map((f) => f.filename).join(', ')} from storage; ${result.removed.length} removed, ${result.shared.length} kept (shared)`)
    return bad(`couldn’t remove ${result.failed.map((f) => f.filename).join(', ')} from storage, so the sale was not deleted. try again.`, 502, {
      code: 'partial',
      failed: result.failed.map((f) => f.filename),
      removed: result.removed.length,
      kept_shared: result.shared.length,
    })
  }
  await db.batch([
    db.prepare('DELETE FROM sale_items WHERE sale_id = ?1').bind(sale.id),
    db.prepare('DELETE FROM sale_events WHERE sale_id = ?1').bind(sale.id),
    db.prepare('DELETE FROM sale_files WHERE sale_id = ?1').bind(sale.id),
    db.prepare('DELETE FROM sales WHERE id = ?1').bind(sale.id),
  ])
  return json({ ok: true, deleted: order, files: { removed: result.removed.length, kept_shared: result.shared.length } })
}

/* ---- uploads ---- */

async function startUpload(env: Env, db: D1Database, request: Request, sale: SaleRow) {
  if (!env.DELIVERIES_BUCKET) return bad('file storage not connected (DELIVERIES_BUCKET binding missing).', 503)
  if (sale.status === 'cancelled' || sale.status === 'refunded') return bad(`this sale is ${sale.status}.`, 409)
  const b = await body(request)
  if (b instanceof Response) return b
  const filename = cleanFilename(str(b.filename, 300))
  const size = typeof b.size === 'number' && Number.isInteger(b.size) ? b.size : -1
  const ext = (filename.match(/\.([a-z0-9]+)$/i)?.[1] ?? '').toLowerCase()
  const t = FILE_TYPES[ext]
  if (!t) return bad('file type not allowed. use mp3, wav, zip (stems), jpg or png.', 415)
  if (size <= 0) return bad('empty file', 400)
  if (size > MAX_FILE_BYTES) return bad('file too large (max 2 GB).', 413)

  // which beat: required once a sale has beat rows (migration 0005); older sales have one beat, 'main'
  const items = await storedItems(db, sale.id)
  const itemRaw = typeof b.item_id === 'string' ? b.item_id : ''
  let itemId: string | null = null
  if (items.length) {
    if (items.length === 1 && (!itemRaw || itemRaw === 'main')) itemId = items[0].id
    else if (items.some((i) => i.id === itemRaw)) itemId = itemRaw
    else return bad(itemRaw ? 'that beat is not on this sale.' : 'pick the beat this file is for.', 400)
  } else if (itemRaw && itemRaw !== 'main') return bad('that beat is not on this sale.', 400)

  const slot = typeof b.slot === 'string' && b.slot ? b.slot : null
  if (slot !== null) {
    if (!SLOTS[slot]) return bad('unknown slot. use mp3, stems or artwork.', 400)
    if (!SLOTS[slot].includes(ext)) return bad(slot === 'mp3' ? 'the MP3 slot takes an .mp3 file.' : slot === 'stems' ? 'the stems slot takes a .zip file.' : 'artwork is a .jpg or .png file.', 415)
  }
  const extra = itemId || slot

  const id = newId('f_')
  const key = `sales/${sale.id}/${id}.${ext}`
  const upload = await env.DELIVERIES_BUCKET.createMultipartUpload(key, { httpMetadata: { contentType: t.type } })
  const cols = 'id, sale_id, kind, filename, ext, size, content_type, r2_key, upload_id, part_size, status, created_at'
  await db
    .prepare(
      extra
        ? `INSERT INTO sale_files (${cols}, item_id, slot) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'uploading', ?11, ?12, ?13)`
        : `INSERT INTO sale_files (${cols}) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'uploading', ?11)`,
    )
    .bind(...[id, sale.id, t.kind, filename, ext, size, t.type, key, upload.uploadId, PART_BYTES, nowIso(), ...(extra ? [itemId, slot] : [])])
    .run()
  return json({ ok: true, file: { id, filename, kind: t.kind, size, item_id: itemId, slot }, partSize: PART_BYTES, parts: Math.ceil(size / PART_BYTES) })
}

/** Other file rows (any sale) pointing at the same stored object: a duplicated sale shares its original's files. */
async function sharedCount(db: D1Database, key: string, exceptId: string): Promise<number> {
  const r = await db.prepare('SELECT COUNT(*) AS n FROM sale_files WHERE r2_key = ?1 AND id != ?2').bind(key, exceptId).first<{ n: number }>()
  return r?.n ?? 0
}

async function fileOf(db: D1Database, sale: SaleRow, fid: string) {
  return db.prepare('SELECT * FROM sale_files WHERE id = ?1 AND sale_id = ?2').bind(fid, sale.id).first<FileRow>()
}

async function dropUpload(env: Env, db: D1Database, f: FileRow) {
  if (f.upload_id) await env.DELIVERIES_BUCKET!.resumeMultipartUpload(f.r2_key, f.upload_id).abort().catch(() => undefined)
  await db.prepare('DELETE FROM sale_files WHERE id = ?1').bind(f.id).run()
}

async function putPart(env: Env, db: D1Database, request: Request, sale: SaleRow, fid: string, nRaw: string) {
  if (!env.DELIVERIES_BUCKET) return bad('file storage not connected (DELIVERIES_BUCKET binding missing).', 503)
  const f = await fileOf(db, sale, fid)
  if (!f || f.status !== 'uploading' || !f.upload_id) return bad('upload not found', 404)
  const parts = Math.ceil(f.size / f.part_size)
  const n = Number(nRaw)
  if (!Number.isInteger(n) || n < 1 || n > parts) return bad('bad part number', 400)
  const expected = n < parts ? f.part_size : f.size - (parts - 1) * f.part_size
  const declared = Number(request.headers.get('Content-Length') ?? expected)
  if (declared > f.part_size) return bad('part too large', 413)
  const bytes = new Uint8Array(await request.arrayBuffer())
  if (bytes.byteLength !== expected) return bad(`part ${n} should be ${expected} bytes, got ${bytes.byteLength}`, 400)
  if (n === 1) {
    if (!sniffFile(bytes.subarray(0, 16), f.ext)) {
      await dropUpload(env, db, f)
      return bad(`file contents don't match .${f.ext}. upload rejected.`, 415)
    }
    await db.prepare('UPDATE sale_files SET checked = 1 WHERE id = ?1').bind(f.id).run()
  }
  const part = await env.DELIVERIES_BUCKET.resumeMultipartUpload(f.r2_key, f.upload_id).uploadPart(n, bytes)
  return json({ ok: true, partNumber: part.partNumber, etag: part.etag })
}

async function completeUpload(env: Env, db: D1Database, request: Request, sale: SaleRow, fid: string) {
  if (!env.DELIVERIES_BUCKET) return bad('file storage not connected (DELIVERIES_BUCKET binding missing).', 503)
  const f = await fileOf(db, sale, fid)
  if (!f || f.status !== 'uploading' || !f.upload_id) return bad('upload not found', 404)
  if (!f.checked) return bad('the first part was never checked. upload it again.', 415)
  const b = await body(request)
  if (b instanceof Response) return b
  const raw = Array.isArray(b.parts) ? b.parts : []
  const parts = raw
    .map((p) => (p && typeof p === 'object' ? { partNumber: Number((p as Record<string, unknown>).partNumber), etag: String((p as Record<string, unknown>).etag ?? '') } : null))
    .filter((p): p is R2UploadedPart => !!p && Number.isInteger(p.partNumber) && !!p.etag)
    .sort((a, z) => a.partNumber - z.partNumber)
  const want = Math.ceil(f.size / f.part_size)
  if (parts.length !== want || parts.some((p, i) => p.partNumber !== i + 1)) return bad(`expected ${want} parts`, 400)
  try {
    await env.DELIVERIES_BUCKET.resumeMultipartUpload(f.r2_key, f.upload_id).complete(parts)
  } catch (e) {
    return bad(`upload could not be finished: ${String(e).slice(0, 200)}`, 502)
  }
  const head = await env.DELIVERIES_BUCKET.head(f.r2_key)
  if (!head || head.size !== f.size) {
    await env.DELIVERIES_BUCKET.delete(f.r2_key)
    await db.prepare('DELETE FROM sale_files WHERE id = ?1').bind(f.id).run()
    return bad('uploaded size does not match. upload it again.', 400)
  }
  await db.prepare("UPDATE sale_files SET status = 'ready', upload_id = NULL WHERE id = ?1").bind(f.id).run()
  await logEvent(db, sale.id, 'file_added', `${f.filename} (${f.kind})`)
  // a slot holds one file: the new one replaces whatever was there
  if (f.slot) {
    const old = (
      await db
        .prepare("SELECT * FROM sale_files WHERE sale_id = ?1 AND slot = ?2 AND COALESCE(item_id, '') = ?3 AND status = 'ready' AND id != ?4")
        .bind(sale.id, f.slot, f.item_id ?? '', f.id)
        .all<FileRow>()
    ).results ?? []
    for (const o of old) {
      // a duplicated sale may share this object: keep it while another row uses it
      if (!(await sharedCount(db, o.r2_key, o.id))) await env.DELIVERIES_BUCKET.delete(o.r2_key)
      await db.prepare('DELETE FROM sale_files WHERE id = ?1').bind(o.id).run()
      await logEvent(db, sale.id, 'file_replaced', `${o.filename} -> ${f.filename}`)
    }
  }
  return json({ ok: true })
}

/** The artwork image itself, inline, for the admin thumbnail. Same auth as the rest of /api/admin; not counted as a download. */
async function preview(env: Env, db: D1Database, sale: SaleRow, fid: string, head: boolean) {
  const none = () => new Response('not found', { status: 404, headers: { 'Cache-Control': 'private, no-store', 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' } })
  if (!env.DELIVERIES_BUCKET) return bad('file storage not connected (DELIVERIES_BUCKET binding missing).', 503)
  if (!/^f_[0-9a-f]{24}$/.test(fid)) return none()
  const file = await db.prepare('SELECT * FROM sale_files WHERE id = ?1 AND sale_id = ?2').bind(fid, sale.id).first<FileRow>()
  if (!file || !canPreview(file)) return none()
  const object = head ? await env.DELIVERIES_BUCKET.head(file.r2_key) : await env.DELIVERIES_BUCKET.get(file.r2_key)
  if (!object) return none()
  return new Response(head || !('body' in object) ? null : (object as R2ObjectBody).body, { status: 200, headers: inlineImageHeaders(file, object.size, object.httpEtag) })
}

async function deleteFile(env: Env, db: D1Database, sale: SaleRow, fid: string) {
  if (!env.DELIVERIES_BUCKET) return bad('file storage not connected (DELIVERIES_BUCKET binding missing).', 503)
  const f = await fileOf(db, sale, fid)
  if (!f) return bad('file not found', 404)
  if (f.status === 'uploading') await dropUpload(env, db, f)
  else {
    if (!(await sharedCount(db, f.r2_key, f.id))) await env.DELIVERIES_BUCKET.delete(f.r2_key)
    await db.prepare('DELETE FROM sale_files WHERE id = ?1').bind(f.id).run()
    await logEvent(db, sale.id, 'file_removed', f.filename)
  }
  return json({ ok: true })
}

/* ---- licenses ---- */

async function saveLicense(db: D1Database, request: Request, type: string) {
  if (!isLicenseType(type)) return bad('unknown license', 404)
  const b = await body(request)
  if (b instanceof Response) return b
  const name = str(b.name, 60) || DEFAULT_TEMPLATES[type].name
  const text = typeof b.body === 'string' ? b.body.replace(/\r\n/g, '\n').trim() : ''
  if (!text) return bad('invalid', 422, { fields: { body: 'the license text is empty.' } })
  if (text.length > 30000) return bad('invalid', 422, { fields: { body: 'max 30,000 characters.' } })
  const cur = await readTemplate(db, type)
  await db
    .prepare('INSERT INTO license_templates (type, name, body, version, updated_at) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(type) DO UPDATE SET name = excluded.name, body = excluded.body, version = excluded.version, updated_at = excluded.updated_at')
    .bind(type, name, text, cur.version + 1, nowIso())
    .run()
  return json({ templates: await readTemplates(db) })
}

/* ---- router ---- */

export const onRequest: PagesFunction<Env, 'path'> = async (ctx: Ctx) => {
  const { request, env, params } = ctx
  if (!env.DB) return bad('database not configured (DB binding missing)', 503)
  const db = env.DB
  const url = new URL(request.url)
  const origin = url.origin
  const seg = (Array.isArray(params.path) ? params.path : params.path ? [params.path] : []).map(String)
  const m = request.method

  try {
    if (seg.length === 0) {
      if (m === 'GET') return await list(env, db, url)
      if (m === 'POST') return await create(env, db, request, origin)
      return bad('method not allowed', 405)
    }
    if (seg[0] === 'licenses') {
      if (seg.length === 1 && m === 'GET') return json({ templates: await readTemplates(db) })
      if (seg.length === 2 && m === 'PUT') return await saveLicense(db, request, seg[1])
      return bad('not found', 404)
    }

    const sale = /^s_[0-9a-f]{24}$/.test(seg[0]) ? await getSale(db, seg[0]) : null
    if (!sale) return bad('sale not found', 404)
    const [, action, fid, sub, n] = seg

    if (!action) {
      if (m === 'GET') return await detail(env, db, sale.id, origin)
      if (m === 'PATCH') return await patch(env, db, request, sale, origin)
      if (m === 'DELETE') return await deleteSale(env, db, request, sale)
      return bad('method not allowed', 405)
    }
    if (action === 'files') {
      if (!fid && m === 'POST') return await startUpload(env, db, request, sale)
      if (fid && sub === 'parts' && n && m === 'PUT') return await putPart(env, db, request, sale, fid, n)
      if (fid && sub === 'complete' && m === 'POST') return await completeUpload(env, db, request, sale, fid)
      if (fid && !sub && m === 'DELETE') return await deleteFile(env, db, sale, fid)
      if (fid && sub === 'preview' && !n && (m === 'GET' || m === 'HEAD')) return await preview(env, db, sale, fid, m === 'HEAD')
      return bad('not found', 404)
    }
    if (m !== 'POST' || seg.length !== 2) return bad('not found', 404)
    switch (action) {
      case 'record-payment':
        return await recordPayment(env, db, request, sale, origin)
      case 'stripe-link':
        return await stripeLink(env, db, request, sale, origin)
      case 'resend':
        return await resend(env, db, sale, origin)
      case 'new-link':
        return await newLink(env, db, sale, origin)
      case 'revoke':
        return await revoke(env, db, sale, origin)
      case 'cancel':
        return await cancel(env, db, sale, origin)
      case 'duplicate':
        return await duplicate(env, db, request, sale, origin)
      default:
        return bad('not found', 404)
    }
  } catch (e) {
    const msg = String(e)
    if (/no such table: (sales|sale_files|sale_events|stripe_events|license_templates)\b/i.test(msg)) return bad('sales tables missing: apply migrations/0004_direct_sales.sql', 503)
    if (/no such column: order_no/i.test(msg)) return bad('sales tables are out of date: apply migrations/0006_order_numbers.sql', 503)
    if (isMissingSchema(e)) return bad('sales tables are out of date: apply migrations/0005_sale_items.sql (then 0006_order_numbers.sql)', 503)
    console.error('sales api', msg)
    return bad('something went wrong. try again.', 500)
  }
}
