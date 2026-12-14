import { createToken, safeEqual, sessionCookie } from '../../_lib/auth'
import { json, type Env } from '../../_lib/env'

// Rate limit: 5 wrong passwords per IP per 15 minutes (D1 admin_login_failures, migration 0004).
// If the table isn't there yet, login works exactly as before.
const LIMIT = { max: 5, minutes: 15 }

async function ipHash(request: Request): Promise<string> {
  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown'
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`koast-admin:${ip}`))
  return [...new Uint8Array(d)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('')
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  if (!env.ADMIN_PASSWORD) return json({ error: 'admin is not configured (ADMIN_PASSWORD missing)' }, { status: 503 })

  const hash = await ipHash(request)
  const since = new Date(Date.now() - LIMIT.minutes * 60_000).toISOString()
  if (env.DB) {
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM admin_login_failures WHERE ip_hash = ?1 AND at > ?2')
      .bind(hash, since)
      .first<{ n: number }>()
      .catch(() => null)
    if ((n?.n ?? 0) >= LIMIT.max) {
      return json({ error: `too many wrong passwords. try again in ${LIMIT.minutes} minutes.` }, { status: 429, headers: { 'Retry-After': String(LIMIT.minutes * 60) } })
    }
  }

  let password = ''
  try {
    const body = (await request.json()) as { password?: unknown }
    if (typeof body.password === 'string') password = body.password
  } catch {
    return json({ error: 'bad request' }, { status: 400 })
  }

  if (!(await safeEqual(password, env.ADMIN_PASSWORD))) {
    if (env.DB) {
      await env.DB.prepare('INSERT INTO admin_login_failures (ip_hash, at) VALUES (?1, ?2)').bind(hash, new Date().toISOString()).run().catch(() => undefined)
      // keep the table small: drop entries older than a day
      await env.DB.prepare('DELETE FROM admin_login_failures WHERE at < ?1').bind(new Date(Date.now() - 86_400_000).toISOString()).run().catch(() => undefined)
    }
    await new Promise((r) => setTimeout(r, 600)) // slow down guessing
    return json({ error: 'wrong password' }, { status: 401 })
  }

  if (env.DB) await env.DB.prepare('DELETE FROM admin_login_failures WHERE ip_hash = ?1').bind(hash).run().catch(() => undefined)
  const token = await createToken(env.ADMIN_PASSWORD)
  return json({ ok: true }, { headers: { 'Set-Cookie': sessionCookie(token) } })
}
