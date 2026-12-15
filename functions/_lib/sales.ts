// Direct sales / beat delivery: shared server logic (admin API, Stripe webhook, download pages).
// Docs: docs/direct-sales.md
import { destination } from './contact'
import { siteSocials } from './socials'
import { localBase, sendResend } from './email'
import type { Env } from './env'
import { deliveryEmail } from './sales-render'

export const DELIVERY_FROM = 'koast <deliveries@koast.studio>'

export const MANUAL_METHODS = ['free', 'apple_pay', 'zelle', 'venmo', 'other'] as const
export const METHODS = [...MANUAL_METHODS, 'stripe'] as const
export type Method = (typeof METHODS)[number]
export const METHOD_LABEL: Record<Method, string> = { free: 'Free', apple_pay: 'Apple Pay', zelle: 'Zelle', venmo: 'Venmo', other: 'Other', stripe: 'Stripe' }
export const isMethod = (v: unknown): v is Method => typeof v === 'string' && (METHODS as readonly string[]).includes(v)
/** What the customer and admin see for the payment method: an "other" payment shows its own label. */
export function methodLabel(s: { payment_method: string; payment_label?: string | null }): string {
  if (s.payment_method === 'other' && s.payment_label?.trim()) return s.payment_label.trim()
  return METHOD_LABEL[s.payment_method as Method] ?? 'Other'
}
export const PAYMENT_LABEL_MAX = 40
export const isManual = (v: unknown): v is (typeof MANUAL_METHODS)[number] => typeof v === 'string' && (MANUAL_METHODS as readonly string[]).includes(v)

export type Status = 'draft' | 'awaiting_payment' | 'paid' | 'cancelled' | 'refunded' | 'disputed'

export type SaleRow = {
  id: string
  created_at: string
  updated_at: string
  customer_name: string
  customer_email: string
  beat_title: string
  beat_ref: string | null
  beat_key: string
  license_type: string
  license_name: string
  license_version: number
  license_terms: string
  custom_terms: string
  notes: string
  amount_cents: number
  /** migration 0007: 1 = the amount was left blank (amount_cents is 0, shown as nothing, never "$0" / "free") */
  amount_omitted?: number
  currency: string
  payment_method: Method
  payment_ref: string
  status: Status
  paid_at: string | null
  closed_at: string | null
  stripe_price_id: string | null
  stripe_link_id: string | null
  stripe_link_url: string | null
  stripe_session_id: string | null
  stripe_payment_intent: string | null
  token_version: number
  token_hash: string | null
  access_revoked_at: string | null
  email_count: number
  email_attempts: number
  email_sent_at: string | null
  email_error: string | null
  /** migration 0005; missing (undefined) before it is applied */
  payment_label?: string
  /** migration 0006: "KST-123"; null for sales made before it, missing (undefined) before it is applied */
  order_no?: string | null
}

/** One beat on a sale, with its own license copy (migration 0005). Older sales have one virtual item, id 'main'. */
export type ItemRow = {
  id: string
  sale_id: string
  position: number
  beat_title: string
  beat_ref: string | null
  beat_key: string
  license_type: string
  license_name: string
  license_version: number
  license_terms: string
  custom_terms: string
  /** display-only value of a traded beat (migration 0009); null / absent = none */
  value_cents?: number | null
}

export type FileRow = {
  id: string
  sale_id: string
  kind: string
  filename: string
  ext: string
  size: number
  content_type: string
  r2_key: string
  upload_id: string | null
  part_size: number
  checked: number
  status: 'uploading' | 'ready'
  created_at: string
  downloads: number
  last_download_at: string | null
  /** migration 0005: the beat (sale_items.id) and slot (mp3 / stems / artwork) a file belongs to */
  item_id?: string | null
  slot?: string | null
}

export const nowIso = () => new Date().toISOString()

export function newId(prefix: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12))
  return prefix + [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** The 8-character code older order numbers were built from (first 8 hex of the sale id, uppercase). */
export const orderCode = (id: string) => id.replace(/^s_/, '').slice(0, 8).toUpperCase()

/** Order numbers for new sales: "KST-" and three digits. 900 possible numbers (KST-100 to KST-999). */
export const ORDER_MIN = 100
export const ORDER_MAX = 999
export const ORDER_RE = /^KST-\d{3}$/

/**
 * A random order number that is not in `taken`, or null when every number is used. Picks from the free numbers
 * directly, so it never loops on collisions however full the range is. `taken` holds every stored order number;
 * older K-XXXXXXXX / KS-XXXXXXXX numbers can't equal a KST- number, so they never need to be excluded.
 */
export function pickOrderNumber(taken: Iterable<string>, rand: (n: number) => number = randomBelow): string | null {
  const used = new Set(taken)
  const free: string[] = []
  for (let n = ORDER_MIN; n <= ORDER_MAX; n++) if (!used.has(`KST-${n}`)) free.push(`KST-${n}`)
  return free.length ? free[rand(free.length)] : null
}

/** Uniform random integer in [0, n), from the platform CSPRNG (no modulo bias). */
export function randomBelow(n: number): number {
  const limit = Math.floor(0x1_0000_0000 / n) * n
  const buf = new Uint32Array(1)
  do crypto.getRandomValues(buf)
  while (buf[0] >= limit)
  return buf[0] % n
}

export const ORDER_TRIES = 5
export const isOrderTaken = (e: unknown) => /UNIQUE constraint failed: sales\.order_no/i.test(String(e))

/**
 * Give a new sale a KST- number nobody has: read the stored numbers, pick a free one, insert. The unique index on
 * sales.order_no (migration 0006) is the real guarantee: if another sale took the same number between the read and
 * the insert, the insert fails on that index and we read and pick again (up to ORDER_TRIES times). Returns
 * { exhausted: true } when every number is used.
 */
export async function withOrderNumber<T>(
  readTaken: () => Promise<string[]>,
  insert: (order: string) => Promise<T>,
  rand?: (n: number) => number,
): Promise<{ value: T; order: string; attempts: number } | { exhausted: true }> {
  for (let attempt = 1; ; attempt++) {
    const order = pickOrderNumber(await readTaken(), rand)
    if (!order) return { exhausted: true }
    try {
      return { value: await insert(order), order, attempts: attempt }
    } catch (e) {
      if (attempt < ORDER_TRIES && isOrderTaken(e)) continue
      throw e
    }
  }
}

/**
 * Order number to show for a sale: its stored KST- number (migration 0006). Sales from before that have none and
 * keep the number they were issued, derived from the id: "KS-XXXXXXXX" if that is what their license copy says
 * (the very first sales), else "K-XXXXXXXX". No data is migrated.
 */
export function orderFor(sale: { id: string; order_no?: string | null; license_terms?: string | null }): string {
  if (sale.order_no) return sale.order_no
  const code = orderCode(sale.id)
  return sale.license_terms?.includes(`KS-${code}`) ? `KS-${code}` : `K-${code}`
}

/** Real sales that can never be deleted, whatever the request says. Checked on the server for every delete. */
export const PROTECTED_ORDERS: ReadonlySet<string> = new Set(['KST-403'])
export const isProtectedSale = (sale: { id: string; order_no?: string | null; license_terms?: string | null }) => PROTECTED_ORDERS.has(orderFor(sale))

/** Storage and database steps releaseSaleFiles needs (injected, so the rules are tested without R2 or D1). */
export type FileCleanupIo = {
  /** how many file rows of OTHER sales point at this stored object (a duplicated sale shares its originals) */
  othersUsing: (key: string) => Promise<number>
  deleteObject: (key: string) => Promise<void>
  abortUpload: (f: FileRow) => Promise<void>
  dropRow: (id: string) => Promise<void>
}

/**
 * Removes a sale's files before the sale itself is deleted. A stored object another sale still uses is kept (only
 * this sale's row goes); an unfinished upload is aborted. A file whose object can't be deleted keeps its row and is
 * reported in `failed`, so nothing is left pointing at a missing object and nothing is orphaned silently: the caller
 * must not delete the sale while anything failed (it can be retried).
 */
export async function releaseSaleFiles(files: FileRow[], io: FileCleanupIo): Promise<{ removed: string[]; shared: string[]; failed: { filename: string; error: string }[] }> {
  const out = { removed: [] as string[], shared: [] as string[], failed: [] as { filename: string; error: string }[] }
  for (const f of files) {
    try {
      if (f.status === 'uploading') {
        await io.abortUpload(f)
        await io.dropRow(f.id)
        out.removed.push(f.filename)
      } else if ((await io.othersUsing(f.r2_key)) > 0) {
        await io.dropRow(f.id)
        out.shared.push(f.filename)
      } else {
        await io.deleteObject(f.r2_key)
        await io.dropRow(f.id)
        out.removed.push(f.filename)
      }
    } catch (e) {
      out.failed.push({ filename: f.filename, error: (e instanceof Error ? e.message : String(e)).slice(0, 200) })
    }
  }
  return out
}

/**
 * What an order-number search means: "KST-123" / "kst 123" -> { kst: 'KST-123' }; an older "K-1A2B3C4D",
 * "KS-1A2B3C4D" or bare "1a2b3c4d" -> { code: '1a2b3c4d' } (looked up by sale id); anything else -> null.
 */
export function orderQuery(q: string): { kst: string } | { code: string } | null {
  const t = q.trim()
  const kst = t.match(/^kst[-\s]?(\d{3})$/i)
  if (kst) return { kst: `KST-${kst[1]}` }
  const m = t.match(/^(?:ks?-)?([0-9a-f]{8})$/i)
  return m ? { code: m[1].toLowerCase() } : null
}

/* ---- amount + label: one display rule everywhere (admin, email, download page, license .txt / .pdf) ----
 * free method                      -> "Free"
 * Other label, amount > 0          -> "$50.00 · Forearm Tattoo"
 * Other label, $0 or blank         -> "Forearm Tattoo"         (the label stands in for the amount; never "free" / "$0")
 * other method, amount > 0         -> "$50.00 · Zelle"
 * other method, explicit $0        -> "$0.00 · Zelle"          (shown as $0, never called free)
 * other method, blank              -> nothing (the amount line is left out)
 */
type Amounted = { payment_method: string; payment_label?: string | null; amount_cents: number; currency?: string; amount_omitted?: number | null }
export const otherLabel = (s: Amounted) => (s.payment_method === 'other' ? (s.payment_label ?? '').trim() : '')
export const hasAmount = (s: Amounted) => !s.amount_omitted && s.amount_cents > 0
export function paidText(s: Amounted): string | null {
  if (s.payment_method === 'free') return 'Free'
  const label = otherLabel(s)
  const amt = money(s.amount_cents, s.currency)
  if (label) return hasAmount(s) ? `${amt} · ${label}` : label
  if (s.amount_omitted) return null
  return `${amt} · ${methodLabel(s)}`
}
/** The fee as the license words it: "free", "$50.00", "$90.00 order total", "Forearm Tattoo", "$50.00 (Forearm Tattoo)", "$0.00", or "" (left out). */
export function feeText(s: Amounted, beats = 1): string {
  if (s.payment_method === 'free') return 'free'
  const label = otherLabel(s)
  const amt = `${money(s.amount_cents, s.currency)}${beats > 1 ? ' order total' : ''}`
  if (label) return hasAmount(s) ? `${amt} (${label})` : label
  if (s.amount_omitted) return ''
  return amt
}

export function money(cents: number, currency = 'usd'): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: currency.toUpperCase() }).format(cents / 100)
}

export function longDate(iso: string): string {
  const d = new Date(iso)
  return new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'America/Los_Angeles' }).format(d)
}

/** Same beat = same BeatStars id if given, else the same title (case / spacing ignored). */
export function beatKey(title: string, ref: string | null | undefined): string {
  const r = (ref ?? '').trim().toLowerCase()
  if (r) return `ref:${r}`
  return `title:${title.trim().toLowerCase().replace(/\s+/g, ' ')}`
}

/**
 * The public artwork for a sale's beats, for the Stripe product image: only a cover that is already public on the site
 * (the beat catalog's own https artwork, from BeatStars), never a delivered file. A beat matches its catalog entry by
 * its BeatStars id (the ref, or the digits in it), else by a title only one catalog beat has. No match, no image.
 * Up to 8 (Stripe's limit), duplicates dropped.
 */
export function publicArtwork(catalog: { id: string; title: string; artwork: string }[], items: { beat_title: string; beat_ref: string | null }[]): string[] {
  const norm = (t: string) => t.trim().toLowerCase().replace(/\s+/g, ' ')
  const out: string[] = []
  for (const it of items) {
    const ref = (it.beat_ref ?? '').trim().toLowerCase()
    const digits = ref.match(/\d{4,}/)?.[0]
    let hit = ref ? catalog.find((b) => b.id.toLowerCase() === ref || (!!digits && b.id === digits)) : undefined
    if (!hit) {
      const same = catalog.filter((b) => norm(b.title) === norm(it.beat_title))
      if (same.length === 1) hit = same[0]
    }
    const url = hit?.artwork ?? ''
    if (/^https:\/\/[^\s"<>]+$/.test(url) && !out.includes(url)) out.push(url)
  }
  return out.slice(0, 8)
}

/* ---- download links: token = HMAC(DELIVERY_LINK_SECRET, sale id + version); only its SHA-256 is stored ---- */

const enc = new TextEncoder()

function b64url(bytes: Uint8Array): string {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export async function sha256Hex(s: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)))
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export async function hmacBytes(key: string, data: string): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(data)))
}

/** 32-byte token, base64url (43 chars). Deterministic per (secret, sale, version) so a resend can rebuild the same link. */
export async function tokenFor(secret: string, saleId: string, version: number): Promise<string> {
  return b64url(await hmacBytes(secret, `koast-delivery:${saleId}:${version}`))
}

export const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/

export const deliveryUrl = (origin: string, token: string) => `${origin}/d/${token}`

/** Replace the sale's link with a new one (version + 1). The old token's hash is overwritten, so the old link dies. */
export async function issueToken(db: D1Database, secret: string, sale: Pick<SaleRow, 'id' | 'token_version'>): Promise<string> {
  const version = sale.token_version + 1
  const token = await tokenFor(secret, sale.id, version)
  const r = await db
    .prepare('UPDATE sales SET token_version = ?1, token_hash = ?2, access_revoked_at = NULL, updated_at = ?3 WHERE id = ?4 AND token_version = ?5')
    .bind(version, await sha256Hex(token), nowIso(), sale.id, sale.token_version)
    .run()
  if (!r.meta.changes) throw new Error('link changed at the same time, try again')
  return token
}

/** The current link for a paid sale. If the secret was rotated, the stored hash no longer matches: issue a fresh link. */
export async function currentToken(db: D1Database, secret: string, sale: SaleRow): Promise<string> {
  if (sale.token_version > 0 && sale.token_hash) {
    const token = await tokenFor(secret, sale.id, sale.token_version)
    if ((await sha256Hex(token)) === sale.token_hash) return token
    await logEvent(db, sale.id, 'link_replaced', 'link secret changed: a new link was made, the old one no longer works')
  }
  return issueToken(db, secret, sale)
}

export async function saleByToken(db: D1Database, token: string): Promise<SaleRow | null> {
  if (!TOKEN_RE.test(token)) return null
  return db.prepare('SELECT * FROM sales WHERE token_hash = ?1').bind(await sha256Hex(token)).first<SaleRow>()
}

/** Files are released only while the sale is paid and its access isn't revoked. */
export const canDownload = (s: SaleRow | null): s is SaleRow => !!s && s.status === 'paid' && !s.access_revoked_at && s.token_version > 0
/** Paid and not revoked (a link may still need to be made, e.g. after a failed delivery step). */
export const isOpen = (s: SaleRow): boolean => s.status === 'paid' && !s.access_revoked_at

export const accessOf = (s: SaleRow): 'open' | 'revoked' | 'closed' => (s.status === 'paid' ? (s.access_revoked_at ? 'revoked' : 'open') : 'closed')

/* ---- events ---- */

export async function logEvent(db: D1Database, saleId: string, type: string, detail = ''): Promise<void> {
  await db.prepare('INSERT INTO sale_events (sale_id, at, type, detail) VALUES (?1, ?2, ?3, ?4)').bind(saleId, nowIso(), type, detail.slice(0, 1000)).run()
}

export const getSale = (db: D1Database, id: string) => db.prepare('SELECT * FROM sales WHERE id = ?1').bind(id).first<SaleRow>()

export async function readyFiles(db: D1Database, saleId: string): Promise<FileRow[]> {
  const { results } = await db.prepare("SELECT * FROM sale_files WHERE sale_id = ?1 AND status = 'ready' ORDER BY created_at, id").bind(saleId).all<FileRow>()
  return results ?? []
}

/** True when D1 says a table / column from a later migration isn't there yet. */
export const isMissingSchema = (e: unknown) => /no such (table|column)/i.test(String(e))

/** The sale itself as its one beat (sales made before migration 0005, or with no item rows). */
export function legacyItem(sale: SaleRow): ItemRow {
  return {
    id: 'main',
    sale_id: sale.id,
    position: 1,
    beat_title: sale.beat_title,
    beat_ref: sale.beat_ref,
    beat_key: sale.beat_key,
    license_type: sale.license_type,
    license_name: sale.license_name,
    license_version: sale.license_version,
    license_terms: sale.license_terms,
    custom_terms: sale.custom_terms,
  }
}

/** The sale's beats, in order. A sale without item rows (or a database without 0005) is one beat. */
export async function storedItems(db: D1Database, saleId: string): Promise<ItemRow[]> {
  try {
    const { results } = await db.prepare('SELECT * FROM sale_items WHERE sale_id = ?1 ORDER BY position, id').bind(saleId).all<ItemRow>()
    return results ?? []
  } catch (e) {
    if (isMissingSchema(e)) return []
    throw e
  }
}

export async function itemsOf(db: D1Database, sale: SaleRow): Promise<ItemRow[]> {
  const rows = await storedItems(db, sale.id)
  return rows.length ? rows : [legacyItem(sale)]
}

/** Files grouped under their beat. Files with no beat (older uploads) go to the first one. */
export function groupFiles<F extends Pick<FileRow, 'item_id'>>(items: ItemRow[], files: F[]): { item: ItemRow; files: F[] }[] {
  const ids = new Set(items.map((i) => i.id))
  return items.map((item, i) => ({ item, files: files.filter((f) => (f.item_id && ids.has(f.item_id) ? f.item_id === item.id : i === 0)) }))
}

type Conflict = Pick<SaleRow, 'id' | 'status' | 'customer_name' | 'created_at' | 'license_terms' | 'order_no'>

/** Other live exclusive sales of the same beat (draft and closed sales don't count), across every beat on a sale. */
export async function exclusiveConflicts(db: D1Database, key: string, exceptId?: string): Promise<Conflict[]> {
  const live = "status IN ('awaiting_payment','paid','disputed') AND id != ?2"
  try {
    const { results } = await db
      .prepare(
        `SELECT s.* FROM sales s WHERE ${live} AND (
           EXISTS (SELECT 1 FROM sale_items i WHERE i.sale_id = s.id AND i.beat_key = ?1 AND i.license_type = 'exclusive')
           OR (NOT EXISTS (SELECT 1 FROM sale_items i WHERE i.sale_id = s.id) AND s.beat_key = ?1 AND s.license_type = 'exclusive')
         ) ORDER BY created_at`,
      )
      .bind(key, exceptId ?? '')
      .all<Conflict>()
    return results ?? []
  } catch (e) {
    if (!isMissingSchema(e)) throw e
    const { results } = await db
      .prepare(`SELECT * FROM sales WHERE beat_key = ?1 AND license_type = 'exclusive' AND ${live} ORDER BY created_at`)
      .bind(key, exceptId ?? '')
      .all<Conflict>()
    return results ?? []
  }
}

/* ---- what is configured ---- */

export function salesConfig(env: Env) {
  return {
    db: !!env.DB,
    bucket: !!env.DELIVERIES_BUCKET,
    links: !!env.DELIVERY_LINK_SECRET && env.DELIVERY_LINK_SECRET.length >= 32,
    email: !!env.RESEND_API_KEY,
    stripe: !!env.STRIPE_SECRET_KEY,
    webhook: !!env.STRIPE_WEBHOOK_SECRET,
  }
}

/* ---- delivery email ---- */

/**
 * Send the receipt + download link + license. Each attempt gets its own number (email_attempts) and a Resend
 * idempotency key built from it, so a retried request can't send the same attempt twice.
 */
export async function sendDelivery(env: Env, db: D1Database, saleId: string, origin: string, reason: 'delivery' | 'resend'): Promise<{ ok: boolean; error: string | null; url: string | null }> {
  const sale = await getSale(db, saleId)
  if (!sale || !isOpen(sale)) return { ok: false, error: 'sale is not paid or access is revoked', url: null }
  if (!env.DELIVERY_LINK_SECRET) return { ok: false, error: 'DELIVERY_LINK_SECRET not set', url: null }
  const token = await currentToken(db, env.DELIVERY_LINK_SECRET, sale)
  const url = deliveryUrl(origin, token)
  if (!env.RESEND_API_KEY) {
    const error = 'RESEND_API_KEY not set: email not sent. share the download link yourself.'
    await db.prepare('UPDATE sales SET email_error = ?1, updated_at = ?2 WHERE id = ?3').bind(error, nowIso(), sale.id).run()
    await logEvent(db, sale.id, 'email_skipped', error)
    return { ok: false, error, url }
  }

  const attempt = await db
    .prepare('UPDATE sales SET email_attempts = email_attempts + 1, updated_at = ?1 WHERE id = ?2 RETURNING email_attempts')
    .bind(nowIso(), sale.id)
    .first<{ email_attempts: number }>()
  const n = attempt?.email_attempts ?? sale.email_attempts + 1
  const [items, files] = await Promise.all([itemsOf(db, sale), readyFiles(db, sale.id)])
  // re-read: currentToken may have just made the link (new version), and the cover address is tied to it
  const live = (await getSale(db, sale.id)) ?? sale
  const covers = Object.fromEntries(Object.entries(await coversFor(env.DELIVERY_LINK_SECRET, live, items, files)).map(([k, v]) => [k, origin + v]))
  const deliverable = files.filter(isDeliverable)
  const groups = groupFiles(items, deliverable)
  const fileCounts = Object.fromEntries(groups.map((g) => [g.item.id, g.files.length]))
  const contents = Object.fromEntries(groups.map((g) => [g.item.id, g.files.map((f) => f.kind)]))
  const socials = await siteSocials(db)
  const mail = deliveryEmail({ sale, items, url, origin, fileCount: deliverable.length, fileCounts, contents, covers, socials })
  const { error } = await sendResend(
    env.RESEND_API_KEY,
    {
      from: DELIVERY_FROM,
      to: sale.customer_email,
      replyTo: await destination(db),
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
      idempotencyKey: `koast-sale-${sale.id}-email-${n}`,
    },
    env.RESEND_API_BASE,
  )
  if (error) {
    await db.prepare('UPDATE sales SET email_error = ?1, updated_at = ?2 WHERE id = ?3').bind(error, nowIso(), sale.id).run()
    await logEvent(db, sale.id, 'email_failed', error)
    return { ok: false, error, url }
  }
  const at = nowIso()
  await db.prepare('UPDATE sales SET email_count = email_count + 1, email_sent_at = ?1, email_error = NULL, updated_at = ?1 WHERE id = ?2').bind(at, sale.id).run()
  await logEvent(db, sale.id, reason === 'resend' ? 'email_resent' : 'email_sent', `to ${sale.customer_email}`)
  return { ok: true, error: null, url }
}

/* ---- Stripe (plain REST, form-encoded) ---- */

export class StripeError extends Error {}

export async function stripe<T>(env: Env, method: 'GET' | 'POST', path: string, params: Record<string, string> = {}, idempotencyKey?: string): Promise<T> {
  if (!env.STRIPE_SECRET_KEY) throw new StripeError('STRIPE_SECRET_KEY not set')
  // No Stripe-Version pin: the account's default API version. Only long-stable fields are read.
  const headers: Record<string, string> = { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}` }
  if (method === 'POST') headers['Content-Type'] = 'application/x-www-form-urlencoded'
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey
  let res: Response
  try {
    res = await fetch(`${localBase(env.STRIPE_API_BASE, 'https://api.stripe.com')}${path}`, {
      method,
      headers,
      body: method === 'POST' ? new URLSearchParams(params).toString() : undefined,
    })
  } catch (e) {
    throw new StripeError(`stripe unreachable: ${String(e).slice(0, 200)}`)
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } }
  if (!res.ok) throw new StripeError(`stripe ${res.status}: ${data.error?.message ?? 'request failed'}`.slice(0, 300))
  return data
}

/**
 * Stripe-Signature check: "t=<unix>,v1=<hex>[,v1=...]", HMAC-SHA256(secret, `${t}.${rawBody}`),
 * timing-safe compare, and the timestamp must be within `tolerance` seconds.
 */
export async function verifyStripeSignature(header: string | null, raw: string, secret: string, tolerance = 300, now = Date.now() / 1000): Promise<boolean> {
  if (!header) return false
  let t = ''
  const sigs: string[] = []
  for (const part of header.split(',')) {
    const [k, v] = part.split('=', 2).map((x) => x?.trim() ?? '')
    if (k === 't') t = v
    else if (k === 'v1' && /^[0-9a-f]{64}$/.test(v)) sigs.push(v)
  }
  const ts = Number(t)
  if (!t || !Number.isFinite(ts) || !sigs.length || Math.abs(now - ts) > tolerance) return false
  const expected = await hmacBytes(secret, `${t}.${raw}`)
  let ok = false
  for (const s of sigs) {
    const got = new Uint8Array(s.match(/../g)!.map((h) => parseInt(h, 16)))
    let diff = got.length ^ expected.length
    for (let i = 0; i < expected.length; i++) diff |= expected[i] ^ (got[i] ?? 0)
    if (diff === 0) ok = true
  }
  return ok
}

/* ---- uploads: allow-list + magic bytes ---- */

export const MAX_FILE_BYTES = 2 * 1024 * 1024 * 1024 // 2 GB
export const PART_BYTES = 32 * 1024 * 1024 // 32 MB per request (Pages Functions take up to ~100 MB per request)

export const FILE_TYPES: Record<string, { kind: string; type: string }> = {
  mp3: { kind: 'mp3', type: 'audio/mpeg' },
  wav: { kind: 'wav', type: 'audio/wav' },
  zip: { kind: 'stems', type: 'application/zip' },
  jpg: { kind: 'artwork', type: 'image/jpeg' },
  jpeg: { kind: 'artwork', type: 'image/jpeg' },
  png: { kind: 'artwork', type: 'image/png' },
}

export const CUSTOM_TERMS_MAX = 20000

/**
 * Custom terms as stored: plain text only. Windows line ends become \n, control characters other than newline and
 * tab are dropped, trailing space is trimmed. Never HTML: every place that shows them escapes them.
 */
export function cleanTerms(v: unknown): string {
  if (typeof v !== 'string') return ''
  return v
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
    .replace(/[ \t]+$/gm, '')
    .replace(/^\n+|\n+$/g, '')
}

/**
 * Artwork is a cover: shown next to the beat (admin, download page, email), never delivered as a file. Only the
 * other slots (mp3 / stems / older loose files) count as files, are listed for download or can be downloaded.
 */
export const isDeliverable = (f: Pick<FileRow, 'kind'>) => f.kind !== 'artwork'

/* ---- cover images: a scoped, image-only address per artwork file ----
 * /cover/<fileId>/<sig>, sig = HMAC(DELIVERY_LINK_SECRET, "koast-cover:" + sale id + file id + link version).
 * It only ever serves that one artwork file, inline. It isn't a download token (different route, different
 * HMAC input, and /d only takes a token whose hash is on the sale), it can't name another file or sale, and it
 * stops working when the sale's access is revoked, its link is replaced (new version) or the artwork is removed. */
export const COVER_RE = /^[A-Za-z0-9_-]{43}$/
export async function coverSig(secret: string, sale: Pick<SaleRow, 'id' | 'token_version'>, fileId: string): Promise<string> {
  return b64url(await hmacBytes(secret, `koast-cover:${sale.id}:${fileId}:${sale.token_version}`))
}
/** Constant-time string compare (both are base64url of the same length when valid). */
export function sameString(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let d = 0
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return d === 0
}
/** Each beat's cover (its latest ready image artwork), as a site-relative /cover/... path. Empty without a secret. */
export async function coversFor(secret: string | undefined, sale: SaleRow, items: ItemRow[], files: FileRow[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  if (!secret || !canDownload(sale)) return out
  for (const { item, files: mine } of groupFiles(items, files)) {
    const art = mine.filter((f) => canPreview(f)).at(-1)
    if (art) out[item.id] = `/cover/${art.id}/${await coverSig(secret, sale, art.id)}`
  }
  return out
}

/** Artwork shown as a thumbnail (admin + download page): a ready artwork file of an image type the slot takes. */
export const PREVIEW_TYPES = new Set(['image/jpeg', 'image/png'])
export const PREVIEW_MAX = 20 * 1024 * 1024
export const canPreview = (f: Pick<FileRow, 'status' | 'kind' | 'content_type' | 'size'>) =>
  f.status === 'ready' && f.kind === 'artwork' && PREVIEW_TYPES.has(f.content_type) && f.size > 0 && f.size <= PREVIEW_MAX

/**
 * Headers for showing a stored image inline: its own (allow-listed) type, never cached, never sniffed, and a CSP
 * sandbox so the response can only ever render as an image, even if opened on its own.
 */
export function inlineImageHeaders(file: Pick<FileRow, 'content_type' | 'filename'>, size: number, etag?: string): Headers {
  const ascii = file.filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')
  const h = new Headers({
    'Content-Type': file.content_type,
    'Content-Length': String(size),
    'Content-Disposition': `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
    'Cache-Control': 'private, no-store',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'X-Content-Type-Options': 'nosniff',
    'X-Robots-Tag': 'noindex, nofollow',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Resource-Policy': 'same-origin',
  })
  if (etag) h.set('ETag', etag)
  return h
}

export function sniffFile(head: Uint8Array, ext: string): boolean {
  const s = (a: number, b: number) => String.fromCharCode(...head.slice(a, b))
  switch (ext) {
    case 'mp3':
      return s(0, 3) === 'ID3' || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0)
    case 'wav':
      return s(0, 4) === 'RIFF' && s(8, 12) === 'WAVE'
    case 'zip':
      return head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04
    case 'jpg':
    case 'jpeg':
      return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff
    case 'png':
      return head[0] === 0x89 && s(1, 4) === 'PNG'
    default:
      return false
  }
}

/** A safe display / download name: no paths, quotes or control characters. */
export function cleanFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? ''
  return base.replace(/[\u0000-\u001f\u007f"<>|*?:]/g, '').replace(/\s+/g, ' ').trim().slice(0, 120) || 'file'
}
