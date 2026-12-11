// GET /api/content: public, read-only. Returns stored overrides keyed by section.
// No DB configured (or any failure) => {} so the site uses its built-in defaults.
import { json, readAll, type Env } from '../_lib/env'

export const onRequestGet: PagesFunction<Env> = async ({ env }) => {
  if (!env.DB) return json({}, { headers: { 'Cache-Control': 'no-cache' } })
  try {
    return json(await readAll(env.DB), { headers: { 'Cache-Control': 'no-cache' } })
  } catch {
    return json({}, { headers: { 'Cache-Control': 'no-cache' } })
  }
}
