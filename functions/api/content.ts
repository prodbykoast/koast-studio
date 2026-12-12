// GET /api/content: public, read-only. Returns stored overrides keyed by section.
// The contact destination address is stripped (server-only).
// No DB configured (or any failure) => {} so the site uses its built-in defaults.
import { json, publicContent, readAll, type Env } from '../_lib/env'

export const onRequestGet: PagesFunction<Env> = async ({ env }) => {
  if (!env.DB) return json({}, { headers: { 'Cache-Control': 'no-cache' } })
  try {
    return json(publicContent(await readAll(env.DB)), { headers: { 'Cache-Control': 'no-cache' } })
  } catch {
    return json({}, { headers: { 'Cache-Control': 'no-cache' } })
  }
}
