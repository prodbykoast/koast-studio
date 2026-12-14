// POST /api/contact {name, email, message, company}
// Public contact form. Validates, rate-limits, saves to D1 (contact_messages) and, when
// RESEND_API_KEY is set, emails it from contact@koast.studio with reply-to = the visitor.
// "company" is a honeypot: people never see it, bots fill it in; those get a quiet 200 and nothing is kept.
import { destination, ipHash, sendEmail, validate } from '../_lib/contact'
import { json, type Env } from '../_lib/env'

const PER_IP = { max: 3, minutes: 10 }
const SITE_WIDE = { max: 60, minutes: 60 }
const MAX_BYTES = 20_000

const since = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const origin = request.headers.get('Origin')
  if (origin && origin !== new URL(request.url).origin) return json({ error: 'bad origin' }, { status: 403 })
  if (!(request.headers.get('Content-Type') ?? '').includes('application/json')) return json({ error: 'expected json' }, { status: 415 })
  const raw = await request.text()
  if (raw.length > MAX_BYTES) return json({ error: 'too large' }, { status: 413 })
  let body: Record<string, unknown>
  try {
    body = JSON.parse(raw)
  } catch {
    return json({ error: 'bad json' }, { status: 400 })
  }

  if (typeof body.company === 'string' && body.company.trim()) return json({ ok: true })

  const { value, errors } = validate(body)
  if (!value) return json({ error: 'invalid', fields: errors }, { status: 422 })

  if (!env.DB && !env.RESEND_API_KEY) return json({ error: 'contact form is not configured' }, { status: 503 })

  const hash = await ipHash(request.headers.get('CF-Connecting-IP') ?? 'unknown')
  if (env.DB) {
    try {
      const mine = await env.DB.prepare('SELECT COUNT(*) AS n FROM contact_messages WHERE ip_hash = ?1 AND created_at > ?2').bind(hash, since(PER_IP.minutes)).first<{ n: number }>()
      const all = await env.DB.prepare('SELECT COUNT(*) AS n FROM contact_messages WHERE created_at > ?1').bind(since(SITE_WIDE.minutes)).first<{ n: number }>()
      if ((mine?.n ?? 0) >= PER_IP.max || (all?.n ?? 0) >= SITE_WIDE.max) {
        return json({ error: 'too many messages, try again in a few minutes' }, { status: 429, headers: { 'Retry-After': String(PER_IP.minutes * 60) } })
      }
    } catch {
      // table missing: carry on, the insert below reports it
    }
  }

  let id: number | null = null
  let saveError = ''
  if (env.DB) {
    try {
      const r = await env.DB.prepare('INSERT INTO contact_messages (name, email, message, created_at, ip_hash) VALUES (?1, ?2, ?3, ?4, ?5)')
        .bind(value.name, value.email, value.message, new Date().toISOString(), hash)
        .run()
      id = Number(r.meta.last_row_id) || null
    } catch (e) {
      saveError = String(e)
    }
  }

  let emailError: string | null = 'RESEND_API_KEY not set'
  if (env.RESEND_API_KEY) {
    emailError = await sendEmail(env.RESEND_API_KEY, await destination(env.DB), value, env.RESEND_API_BASE)
    if (env.DB && id != null) {
      await env.DB.prepare('UPDATE contact_messages SET emailed = ?1, email_error = ?2 WHERE id = ?3').bind(emailError ? 0 : 1, emailError, id).run().catch(() => {})
    }
  }

  // delivered if it was saved or emailed; the visitor never sees which
  if (id == null && emailError) {
    console.error('contact: not saved and not emailed', { saveError, emailError })
    return json({ error: 'could not send right now' }, { status: 502 })
  }
  return json({ ok: true })
}
