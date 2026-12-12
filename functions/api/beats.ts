// GET /api/beats: the server's catalog (live, else last good in D1, else the deploy snapshot).
// The browser falls back to this when it can't reach the feed itself (see src/beats/useCatalog.ts).
import { getCatalog } from '../_lib/catalog'
import { json, type Env } from '../_lib/env'

export const onRequestGet: PagesFunction<Env> = async ({ request, env, waitUntil }) => {
  try {
    const { beats, source } = await getCatalog(env, waitUntil, new URL(request.url).origin)
    return json({ beats, source }, { headers: { 'Cache-Control': 'public, max-age=60' } })
  } catch {
    return json({ beats: [], source: 'none' }, { status: 503 })
  }
}
