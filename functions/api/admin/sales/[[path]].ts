// /api/admin/sales/* (auth: ../_middleware.ts, like every /api/admin route). One router for the sales tab:
//
// GET    /api/admin/sales?q=                      list (search by customer name / email / beat) + what's configured
// POST   /api/admin/sales                         create a draft sale (license text copied in now)
// GET    /api/admin/sales/licenses                license templates
// PUT    /api/admin/sales/licenses/<type>         save a template (version + 1; past sales keep their copy)
// GET    /api/admin/sales/<id>                    sale + files + timeline + links
// PATCH  /api/admin/sales/<id>                    customer email / notes
// POST   /api/admin/sales/<id>/files              start an upload {filename, size} -> {file, partSize, parts}
// PUT    /api/admin/sales/<id>/files/<fid>/parts/<n>   one part (raw bytes)
// POST   /api/admin/sales/<id>/files/<fid>/complete    {parts: [{partNumber, etag}]}
// DELETE /api/admin/sales/<id>/files/<fid>
// POST   /api/admin/sales/<id>/record-payment     manual / free: {method, payment_ref} -> paid, link, email
// POST   /api/admin/sales/<id>/stripe-link        draft -> awaiting_payment with a one-use Stripe payment link
// POST   /api/admin/sales/<id>/resend             same link, email again
// POST   /api/admin/sales/<id>/new-link           new link, the old one stops working
// POST   /api/admin/sales/<id>/revoke             stop all downloads for this sale
// POST   /api/admin/sales/<id>/cancel             close the sale (deactivates a pending Stripe link first)
import { json, type Env } from '../../../_lib/env'
import { DEFAULT_TEMPLATES, fillTemplate, isLicenseType, readTemplate, readTemplates } from '../../../_lib/licenses'
import {
  accessOf,
  beatKey,
  canDownload,
  cleanFilename,
  deliveryUrl,
  exclusiveConflicts,
  FILE_TYPES,
  getSale,
  isManual,
  isOpen,
  isMethod,
  issueToken,
  logEvent,
  longDate,
  MAX_FILE_BYTES,
  METHOD_LABEL,
  money,
  newId,
  nowIso,
  orderNumber,
  PART_BYTES,
  readyFiles,
  salesConfig,
  sendDelivery,
  sha256Hex,
  sniffFile,
  stripe,
  StripeError,
  tokenFor,
  type FileRow,
  type SaleRow,
} from '../../../_lib/sales'

type Ctx = EventContext<Env, 'path', unknown>
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const MAX_JSON = 100_000

const bad = (error: string, status = 400, extra: Record<string, unknown> = {}) => json({ error, ...extra }, { status })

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
function toCents(v: unknown): number | null {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim().replace(/^\$/, '').replace(/,/g, '') : ''
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(s)) return null
  const [d, c = ''] = s.split('.')
  return Number(d) * 100 + Number((c + '00').slice(0, 2))
}

/** What the admin sees. The token hash never leaves the server; the link is rebuilt only if it still matches. */
async function view(env: Env, db: D1Database, sale: SaleRow, origin: string) {
  const { token_hash: _h, ...rest } = sale
  void _h
  let download_url: string | null = null
  if (canDownload(sale) && env.DELIVERY_LINK_SECRET && sale.token_hash) {
    const token = await tokenFor(env.DELIVERY_LINK_SECRET, sale.id, sale.token_version)
    if ((await sha256Hex(token)) === sale.token_hash) download_url = deliveryUrl(origin, token)
  }
  const payment_url = sale.status === 'awaiting_payment' && sale.stripe_link_url ? `${sale.stripe_link_url}?prefilled_email=${encodeURIComponent(sale.customer_email)}` : null
  const conflicts = sale.license_type === 'exclusive' ? await exclusiveConflicts(db, sale.beat_key, sale.id) : []
  return {
    ...rest,
    order: orderNumber(sale.id),
    amount: money(sale.amount_cents, sale.currency),
    method_label: METHOD_LABEL[sale.payment_method] ?? sale.payment_method,
    access: accessOf(sale),
    download_url,
    payment_url,
    warnings: conflicts.map((c) => `another exclusive for this beat: ${orderNumber(c.id)} (${c.customer_name}, ${c.status.replace('_', ' ')})`),
  }
}

async function detail(env: Env, db: D1Database, id: string, origin: string, extra: Record<string, unknown> = {}) {
  const sale = await getSale(db, id)
  if (!sale) return bad('sale not found', 404)
  const files = (await db.prepare('SELECT * FROM sale_files WHERE sale_id = ?1 ORDER BY created_at, id').bind(id).all<FileRow>()).results ?? []
  const events = (await db.prepare('SELECT at, type, detail FROM sale_events WHERE sale_id = ?1 ORDER BY id DESC LIMIT 200').bind(id).all()).results ?? []
  return json({
    sale: await view(env, db, sale, origin),
    files: files.map(({ r2_key: _k, upload_id: _u, ...f }) => (void _k, void _u, f)),
    events,
    config: salesConfig(env),
    ...extra,
  })
}

/* ---- handlers ---- */

async function list(env: Env, db: D1Database, url: URL) {
  const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100)
  const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
  const sql = q
    ? "SELECT * FROM sales WHERE customer_name LIKE ?1 ESCAPE '\\' OR customer_email LIKE ?1 ESCAPE '\\' OR beat_title LIKE ?1 ESCAPE '\\' ORDER BY created_at DESC LIMIT 200"
    : 'SELECT * FROM sales ORDER BY created_at DESC LIMIT 200'
  const stmt = q ? db.prepare(sql).bind(like) : db.prepare(sql)
  const { results } = await stmt.all<SaleRow>()
  return json({
    config: salesConfig(env),
    sales: (results ?? []).map((s) => ({
      id: s.id,
      order: orderNumber(s.id),
      created_at: s.created_at,
      customer_name: s.customer_name,
      customer_email: s.customer_email,
      beat_title: s.beat_title,
      license_name: s.license_name,
      amount: money(s.amount_cents, s.currency),
      method_label: METHOD_LABEL[s.payment_method] ?? s.payment_method,
      status: s.status,
      access: accessOf(s),
    })),
  })
}

async function create(env: Env, db: D1Database, request: Request, origin: string) {
  const b = await body(request)
  if (b instanceof Response) return b
  const errors: Record<string, string> = {}
  const name = str(b.customer_name, 120).replace(/[\r\n]+/g, ' ')
  const email = str(b.customer_email, 254)
  const beat = str(b.beat_title, 160).replace(/[\r\n]+/g, ' ')
  const ref = str(b.beat_ref, 80)
  const type = b.license_type
  const method = b.payment_method
  const custom = typeof b.custom_terms === 'string' ? b.custom_terms.replace(/\r\n/g, '\n') : ''
  const notes = typeof b.notes === 'string' ? b.notes.replace(/\r\n/g, '\n') : ''
  const cents = toCents(b.amount)

  if (!name || name.length > 120) errors.customer_name = 'name is required (max 120).'
  if (!email || email.length > 254 || !EMAIL_RE.test(email) || /[\r\n,;<>]/.test(email)) errors.customer_email = 'enter a valid email.'
  if (!beat || beat.length > 160) errors.beat_title = 'beat title is required (max 160).'
  if (ref.length > 80) errors.beat_ref = 'max 80 characters.'
  if (!isLicenseType(type)) errors.license_type = 'pick a license.'
  if (!isMethod(method)) errors.payment_method = 'pick a payment method.'
  if (custom.length > 20000) errors.custom_terms = 'max 20,000 characters.'
  if (notes.length > 5000) errors.notes = 'max 5,000 characters.'
  if (cents === null || cents > 100_000_00) errors.amount = 'enter an amount like 50 or 49.99.'
  else if (method === 'free' && cents !== 0) errors.amount = 'a free sale is 0.'
  else if (method !== 'free' && cents === 0) errors.amount = '0 means free: pick free as the payment method.'
  else if (method === 'stripe' && cents < 50) errors.amount = 'stripe needs at least $0.50.'
  if ((type === 'custom' || type === 'sync') && !custom.trim()) errors.custom_terms = `a ${type} license needs custom terms (the deal, in words).`
  if (Object.keys(errors).length || !isLicenseType(type) || !isMethod(method) || cents === null) return bad('invalid', 422, { fields: errors })

  const id = newId('s_')
  const at = nowIso()
  const tpl = await readTemplate(db, type)
  const key = beatKey(beat, ref)
  const terms = fillTemplate(tpl.body, { customer: name, beat, date: longDate(at), amount: method === 'free' ? 'free' : money(cents), order: orderNumber(id) })
  await db
    .prepare(
      `INSERT INTO sales (id, created_at, updated_at, customer_name, customer_email, beat_title, beat_ref, beat_key, license_type, license_name, license_version,
        license_terms, custom_terms, notes, amount_cents, currency, payment_method, status)
       VALUES (?1, ?2, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, 'usd', ?15, 'draft')`,
    )
    .bind(id, at, name, email, beat, ref || null, key, type, tpl.name, tpl.version, terms, custom, notes, cents, method)
    .run()
  await logEvent(db, id, 'created', `${tpl.name} v${tpl.version} · ${method === 'free' ? 'free' : money(cents)} · ${METHOD_LABEL[method]}`)

  const warnings: string[] = []
  const exclusives = await exclusiveConflicts(db, key, id)
  if (exclusives.length) {
    const list = exclusives.map((c) => `${orderNumber(c.id)} (${c.customer_name}, ${c.status.replace('_', ' ')})`).join(', ')
    warnings.push(type === 'exclusive' ? `this beat already has an exclusive sale: ${list}. check before selling it again.` : `this beat was sold as an exclusive: ${list}.`)
    await logEvent(db, id, 'warning', warnings[warnings.length - 1])
  }
  if (type === 'exclusive') warnings.push('exclusive: once paid, take this beat down from BeatStars.')
  return detail(env, db, id, origin, { created: true, warnings })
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
  if (sets.length) {
    sets.push('updated_at = ?')
    vals.push(nowIso(), sale.id)
    await db.prepare(`UPDATE sales SET ${sets.join(', ')} WHERE id = ?`).bind(...vals).run()
  }
  return detail(env, db, sale.id, origin)
}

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
  if (!isManual(method)) return bad('pick a manual method: free, apple pay, zelle, venmo or other. stripe payments are recorded by stripe.', 422)
  if (method === 'free' && sale.amount_cents !== 0) return bad(`this sale is ${money(sale.amount_cents)}, not free. cancel it and make a free one instead.`, 422)
  if (method !== 'free' && sale.amount_cents === 0) return bad('this sale is $0: record it as free.', 422)
  if (sale.status !== 'draft' && sale.status !== 'awaiting_payment') return bad(`can't record a payment on a ${sale.status.replace('_', ' ')} sale.`, 409)
  const missing = needsDelivery(env)
  if (missing) return bad(missing, 503)
  if (!(await readyFiles(db, sale.id)).length) return bad('upload at least one file first.', 409)

  // a pending stripe link must be switched off first, or the customer could still pay it
  if (sale.status === 'awaiting_payment' && sale.stripe_link_id) {
    const err = await deactivateLink(env, db, sale)
    if (err) return bad(`couldn't switch off the stripe link, so nothing was changed: ${err}`, 502)
  }

  const at = nowIso()
  const r = await db
    .prepare("UPDATE sales SET status = 'paid', paid_at = ?1, payment_method = ?2, payment_ref = ?3, updated_at = ?1 WHERE id = ?4 AND status IN ('draft','awaiting_payment')")
    .bind(at, method, ref, sale.id)
    .run()
  if (!r.meta.changes) return bad('this sale changed at the same time. reload it.', 409)
  await logEvent(db, sale.id, 'paid', `${method === 'free' ? 'free' : `${METHOD_LABEL[method]} ${money(sale.amount_cents)}`}${ref ? ` · ref ${ref}` : ''} (recorded by admin)`)
  await issueToken(db, env.DELIVERY_LINK_SECRET!, { id: sale.id, token_version: sale.token_version })
  await logEvent(db, sale.id, 'link_created')
  const sent = await sendDelivery(env, db, sale.id, origin, 'delivery')
  return detail(env, db, sale.id, origin, { email: { sent: sent.ok, error: sent.error } })
}

async function stripeLink(env: Env, db: D1Database, sale: SaleRow, origin: string) {
  if (sale.status !== 'draft') return bad(`a stripe link can only be made for a draft sale (this one is ${sale.status.replace('_', ' ')}).`, 409)
  if (sale.payment_method !== 'stripe') return bad('this sale is set to a manual payment method. record the payment instead.', 409)
  if (!env.STRIPE_SECRET_KEY) return bad('stripe is not connected (STRIPE_SECRET_KEY missing).', 503)
  if (!env.STRIPE_WEBHOOK_SECRET) return bad('stripe payments can’t be confirmed yet (STRIPE_WEBHOOK_SECRET missing), so no link was made.', 503)
  const missing = needsDelivery(env)
  if (missing) return bad(missing, 503)
  if (!(await readyFiles(db, sale.id)).length) return bad('upload the files first, so they can go out the moment the payment clears.', 409)

  try {
    const price = await stripe<{ id: string }>(
      env,
      'POST',
      '/v1/prices',
      {
        currency: sale.currency,
        unit_amount: String(sale.amount_cents),
        'product_data[name]': `${sale.beat_title} · ${sale.license_name} license (${orderNumber(sale.id)})`.slice(0, 250),
        'metadata[sale_id]': sale.id,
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
        'payment_intent_data[metadata][sale_id]': sale.id,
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

  const id = newId('f_')
  const key = `sales/${sale.id}/${id}.${ext}`
  const upload = await env.DELIVERIES_BUCKET.createMultipartUpload(key, { httpMetadata: { contentType: t.type } })
  await db
    .prepare(
      "INSERT INTO sale_files (id, sale_id, kind, filename, ext, size, content_type, r2_key, upload_id, part_size, status, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'uploading', ?11)",
    )
    .bind(id, sale.id, t.kind, filename, ext, size, t.type, key, upload.uploadId, PART_BYTES, nowIso())
    .run()
  return json({ ok: true, file: { id, filename, kind: t.kind, size }, partSize: PART_BYTES, parts: Math.ceil(size / PART_BYTES) })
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
  return json({ ok: true })
}

async function deleteFile(env: Env, db: D1Database, sale: SaleRow, fid: string) {
  if (!env.DELIVERIES_BUCKET) return bad('file storage not connected (DELIVERIES_BUCKET binding missing).', 503)
  const f = await fileOf(db, sale, fid)
  if (!f) return bad('file not found', 404)
  if (f.status === 'uploading') await dropUpload(env, db, f)
  else {
    await env.DELIVERIES_BUCKET.delete(f.r2_key)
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
      return bad('method not allowed', 405)
    }
    if (action === 'files') {
      if (!fid && m === 'POST') return await startUpload(env, db, request, sale)
      if (fid && sub === 'parts' && n && m === 'PUT') return await putPart(env, db, request, sale, fid, n)
      if (fid && sub === 'complete' && m === 'POST') return await completeUpload(env, db, request, sale, fid)
      if (fid && !sub && m === 'DELETE') return await deleteFile(env, db, sale, fid)
      return bad('not found', 404)
    }
    if (m !== 'POST' || seg.length !== 2) return bad('not found', 404)
    switch (action) {
      case 'record-payment':
        return await recordPayment(env, db, request, sale, origin)
      case 'stripe-link':
        return await stripeLink(env, db, sale, origin)
      case 'resend':
        return await resend(env, db, sale, origin)
      case 'new-link':
        return await newLink(env, db, sale, origin)
      case 'revoke':
        return await revoke(env, db, sale, origin)
      case 'cancel':
        return await cancel(env, db, sale, origin)
      default:
        return bad('not found', 404)
    }
  } catch (e) {
    const msg = String(e)
    if (/no such table/i.test(msg)) return bad('sales tables missing: apply migrations/0004_direct_sales.sql', 503)
    console.error('sales api', msg)
    return bad('something went wrong. try again.', 500)
  }
}
