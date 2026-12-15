// POST /api/stripe/webhook: Stripe tells us a payment cleared (or was refunded / disputed).
// Public route (Stripe calls it), so nothing is trusted until the Stripe-Signature checks out.
//
// - Bad / missing signature: 400, nothing read, nothing changed.
// - Each event id is handled once (stripe_events). A repeated delivery is acknowledged and ignored.
// - Files unlock only on a verified, paid checkout session whose amount and currency match the sale, through a
//   conditional update (awaiting_payment -> paid): only the request that wins it sends the email, so a duplicate
//   or a second "paid" event can never send a second email.
// - Full refund -> refunded, dispute opened -> disputed: downloads stop. Dispute won -> paid again.
// - Shared Stripe account (MAKE WAVS uses it too): every event is checked for ownership after the signature and
//   before anything else (see owner()). Anything not Koast's is acknowledged with 200 (so Stripe stops retrying),
//   recorded as ignored in stripe_events.outcome, and changes nothing: no sale, no email, no error.
// Subscribe: checkout.session.completed, checkout.session.async_payment_succeeded, checkout.session.async_payment_failed,
//            charge.refunded, charge.dispute.created, charge.dispute.closed
import { json, type Env } from '../../_lib/env'
import { issueToken, logEvent, money, nowIso, sendDelivery, verifyStripeSignature, type SaleRow } from '../../_lib/sales'
import { foreignApp } from '../../_lib/stripe-owner'

const MAX_BYTES = 512_000

type Obj = Record<string, unknown>
const s = (v: unknown) => (typeof v === 'string' ? v : '')
const idOf = (v: unknown) => (typeof v === 'string' ? v : v && typeof v === 'object' ? s((v as Obj).id) : '')

async function paid(env: Env, db: D1Database, session: Obj, sale: SaleRow, origin: string): Promise<void> {
  const amount = Number(session.amount_total)
  const currency = s(session.currency).toLowerCase()
  if (amount !== sale.amount_cents || currency !== sale.currency) {
    await logEvent(db, sale.id, 'payment_mismatch', `stripe says ${currency} ${amount}, sale is ${money(sale.amount_cents, sale.currency)}. files not released: check stripe.`)
    return
  }
  const pi = idOf(session.payment_intent)
  const at = nowIso()
  const r = await db
    .prepare("UPDATE sales SET status = 'paid', paid_at = ?1, stripe_session_id = ?2, stripe_payment_intent = ?3, payment_ref = ?4, updated_at = ?1 WHERE id = ?5 AND status = 'awaiting_payment'")
    .bind(at, s(session.id), pi || null, pi || s(session.id), sale.id)
    .run()
  if (!r.meta.changes) {
    if (sale.status === 'cancelled') await logEvent(db, sale.id, 'paid_after_cancel', `stripe payment ${pi || s(session.id)} came in after this sale was cancelled. files not released: refund it in stripe.`)
    return // already paid (duplicate / second event) or closed: never a second email
  }
  // From here on the sale is paid. Nothing below may throw: a retry of this event would not win the update
  // again, so a failure is logged on the sale (admin: resend) instead of handed back to Stripe.
  try {
    await logEvent(db, sale.id, 'paid', `stripe ${money(sale.amount_cents, sale.currency)} · ${pi || s(session.id)}`)
    if (!env.DELIVERY_LINK_SECRET) {
      await logEvent(db, sale.id, 'email_skipped', 'DELIVERY_LINK_SECRET not set: no link could be made. set it, then resend.')
      return
    }
    await issueToken(db, env.DELIVERY_LINK_SECRET, { id: sale.id, token_version: sale.token_version })
    await logEvent(db, sale.id, 'link_created')
    await sendDelivery(env, db, sale.id, origin, 'delivery')
  } catch (e) {
    console.error('stripe webhook: paid but delivery failed', sale.id, String(e))
    await logEvent(db, sale.id, 'email_failed', `paid, but the delivery step failed: ${String(e).slice(0, 200)}. use resend.`).catch(() => undefined)
  }
}

async function saleForPaymentIntent(db: D1Database, pi: string): Promise<SaleRow | null> {
  return pi ? db.prepare('SELECT * FROM sales WHERE stripe_payment_intent = ?1').bind(pi).first<SaleRow>() : null
}

const SESSION_TYPES = new Set(['checkout.session.completed', 'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed'])
const CHARGE_TYPES = new Set(['charge.refunded', 'charge.dispute.created', 'charge.dispute.closed'])

/**
 * Is this event Koast's, and for which sale? Checked for every event before anything changes. The rule per type:
 *  - checkout.session.*: Koast sessions always come from a Koast payment link, which carries metadata
 *    {sale_id, order, app: "koast"} (links made before the app tag carry sale_id / order only; Stripe copies link
 *    metadata onto the session). Foreign: metadata names another app (app / source / site / store / brand /
 *    platform / shop = anything but koast). Koast: the session's payment link is a stored Koast link, or (no link
 *    match) its metadata.sale_id is a Koast sale and, when the session has a payment link, it is that sale's link.
 *    Neither: no Koast identifiers, ignored.
 *  - charge.refunded (a Charge), charge.dispute.created / .closed (a Dispute): these objects carry no checkout
 *    metadata, so they are matched the way they always were, by the payment intent stored on the Koast sale when it
 *    was paid; a charge whose own metadata carries a Koast sale_id (and no other payment intent) also counts.
 *    Foreign: the object's metadata names another app. No stored payment intent or sale id: not Koast's, ignored.
 *  - Any other event type: not one Koast handles, ignored.
 */
async function owner(db: D1Database, type: string, obj: Obj): Promise<{ sale: SaleRow } | { ignore: string }> {
  const meta = (obj.metadata ?? {}) as Obj
  const other = foreignApp(meta)
  if (other) return { ignore: `foreign app ${other.slice(0, 40)}` }
  if (SESSION_TYPES.has(type)) {
    const link = idOf(obj.payment_link)
    if (link) {
      const byLink = await db.prepare('SELECT * FROM sales WHERE stripe_link_id = ?1').bind(link).first<SaleRow>()
      if (byLink) return { sale: byLink }
    }
    const id = s(meta.sale_id)
    const byId = id ? await db.prepare('SELECT * FROM sales WHERE id = ?1').bind(id).first<SaleRow>() : null
    if (!byId) return { ignore: 'no koast sale (payment link / sale_id)' }
    if (link && byId.stripe_link_id !== link) return { ignore: 'payment link is not this sale\'s' }
    return { sale: byId }
  }
  if (CHARGE_TYPES.has(type)) {
    const pi = idOf(obj.payment_intent)
    const byPi = await saleForPaymentIntent(db, pi)
    if (byPi) return { sale: byPi }
    const id = type === 'charge.refunded' ? s(meta.sale_id) : ''
    const byId = id ? await db.prepare('SELECT * FROM sales WHERE id = ?1').bind(id).first<SaleRow>() : null
    if (byId && (!byId.stripe_payment_intent || byId.stripe_payment_intent === pi)) return { sale: byId }
    return { ignore: 'no koast sale (payment intent)' }
  }
  return { ignore: 'event type not handled' }
}

async function handle(env: Env, db: D1Database, type: string, obj: Obj, sale: SaleRow, origin: string): Promise<void> {
  switch (type) {
    case 'checkout.session.completed':
      if (s(obj.payment_status) === 'paid') return paid(env, db, obj, sale, origin)
      await logEvent(db, sale.id, 'payment_pending', 'checkout finished, waiting for the payment to clear')
      return
    case 'checkout.session.async_payment_succeeded':
      return paid(env, db, obj, sale, origin)
    case 'checkout.session.async_payment_failed':
      await logEvent(db, sale.id, 'payment_failed', 'the payment did not clear. files stay locked.')
      return
    case 'charge.refunded': {
      if (obj.refunded === true) {
        const at = nowIso()
        await db.prepare("UPDATE sales SET status = 'refunded', closed_at = ?1, updated_at = ?1 WHERE id = ?2 AND status IN ('paid','disputed')").bind(at, sale.id).run()
        await logEvent(db, sale.id, 'refunded', 'full refund in stripe. downloads stopped.')
      } else {
        await logEvent(db, sale.id, 'partial_refund', `partial refund in stripe (${money(Number(obj.amount_refunded) || 0, sale.currency)}). access kept.`)
      }
      return
    }
    case 'charge.dispute.created': {
      await db.prepare("UPDATE sales SET status = 'disputed', updated_at = ?1 WHERE id = ?2 AND status = 'paid'").bind(nowIso(), sale.id).run()
      await logEvent(db, sale.id, 'disputed', 'chargeback opened. downloads stopped.')
      return
    }
    case 'charge.dispute.closed': {
      if (s(obj.status) === 'won') {
        await db.prepare("UPDATE sales SET status = 'paid', updated_at = ?1 WHERE id = ?2 AND status = 'disputed'").bind(nowIso(), sale.id).run()
        await logEvent(db, sale.id, 'dispute_won', 'chargeback won. downloads open again.')
      } else {
        await logEvent(db, sale.id, 'dispute_closed', `chargeback closed: ${s(obj.status) || 'unknown'}. downloads stay off.`)
      }
      return
    }
    default:
      return
  }
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  if (!env.STRIPE_WEBHOOK_SECRET || !env.DB) return json({ error: 'not configured' }, { status: 503 })
  const raw = await request.text()
  if (raw.length > MAX_BYTES) return json({ error: 'too large' }, { status: 413 })
  if (!(await verifyStripeSignature(request.headers.get('Stripe-Signature'), raw, env.STRIPE_WEBHOOK_SECRET))) {
    return json({ error: 'bad signature' }, { status: 400 })
  }
  let event: Obj
  try {
    event = JSON.parse(raw)
  } catch {
    return json({ error: 'bad json' }, { status: 400 })
  }
  const id = s(event.id)
  if (!id) return json({ error: 'no event id' }, { status: 400 })

  const db = env.DB
  const seen = await db.prepare('INSERT OR IGNORE INTO stripe_events (id, type, received_at) VALUES (?1, ?2, ?3)').bind(id, s(event.type), nowIso()).run()
  if (!seen.meta.changes) return json({ received: true, duplicate: true })
  try {
    const type = s(event.type)
    const obj = (((event.data ?? {}) as Obj).object ?? {}) as Obj
    const who = await owner(db, type, obj)
    if ('ignore' in who) {
      // not Koast's (shared Stripe account): acknowledged so Stripe stops retrying, recorded, nothing else touched
      await db.prepare('UPDATE stripe_events SET outcome = ?1 WHERE id = ?2').bind(`ignored: ${who.ignore}`, id).run().catch(() => undefined) // never a retry over a log line
      console.log('stripe webhook: ignored', id, type, who.ignore)
      return json({ received: true, ignored: true })
    }
    await handle(env, db, type, obj, who.sale, new URL(request.url).origin)
  } catch (e) {
    // let Stripe retry: forget the event so the retry is handled (status changes are conditional, so a retry is safe)
    await db.prepare('DELETE FROM stripe_events WHERE id = ?1').bind(id).run().catch(() => undefined)
    console.error('stripe webhook failed', id, String(e))
    return json({ error: 'failed, will retry' }, { status: 500 })
  }
  return json({ received: true })
}
