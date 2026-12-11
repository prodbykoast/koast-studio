import { createToken, safeEqual, sessionCookie } from '../../_lib/auth'
import { json, type Env } from '../../_lib/env'

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  if (!env.ADMIN_PASSWORD) return json({ error: 'admin is not configured (ADMIN_PASSWORD missing)' }, { status: 503 })

  let password = ''
  try {
    const body = (await request.json()) as { password?: unknown }
    if (typeof body.password === 'string') password = body.password
  } catch {
    return json({ error: 'bad request' }, { status: 400 })
  }

  if (!(await safeEqual(password, env.ADMIN_PASSWORD))) {
    await new Promise((r) => setTimeout(r, 600)) // slow down guessing
    return json({ error: 'wrong password' }, { status: 401 })
  }

  const token = await createToken(env.ADMIN_PASSWORD)
  return json({ ok: true }, { headers: { 'Set-Cookie': sessionCookie(token) } })
}
