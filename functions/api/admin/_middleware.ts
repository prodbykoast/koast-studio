// Guards every /api/admin/* route except login/logout.
import { COOKIE_NAME, getCookie, verifyToken } from '../../_lib/auth'
import { json, type Env } from '../../_lib/env'

const OPEN = new Set(['/api/admin/login', '/api/admin/logout'])

export const onRequest: PagesFunction<Env> = async ({ request, env, next }) => {
  const url = new URL(request.url)

  // Mutations must come from this origin (on top of SameSite=Strict). A browser that sends no Origin still
  // says where the request came from in Sec-Fetch-Site: another site is refused either way.
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    const origin = request.headers.get('Origin')
    if (origin && origin !== url.origin) return json({ error: 'bad origin' }, { status: 403 })
    if (request.headers.get('Sec-Fetch-Site') === 'cross-site') return json({ error: 'bad origin' }, { status: 403 })
  }

  if (OPEN.has(url.pathname)) return next()

  if (!env.ADMIN_PASSWORD) return json({ error: 'admin is not configured (ADMIN_PASSWORD missing)' }, { status: 503 })
  const ok = await verifyToken(getCookie(request, COOKIE_NAME), env.ADMIN_PASSWORD)
  if (!ok) return json({ error: 'unauthorized' }, { status: 401 })
  return next()
}
