// GET  /api/admin/content            -> all stored overrides
// PUT  /api/admin/content {section, value}
//      value = object  -> save override for that section
//      value = null    -> delete override (section goes back to built-in defaults)
import { isSection, json, readAll, type Env } from '../../_lib/env'

const MAX_BYTES = 200_000

export const onRequestGet: PagesFunction<Env> = async ({ env }) => {
  if (!env.DB) return json({ error: 'database not configured (DB binding missing)' }, { status: 503 })
  return json(await readAll(env.DB))
}

export const onRequestPut: PagesFunction<Env> = async ({ request, env }) => {
  if (!env.DB) return json({ error: 'database not configured (DB binding missing)' }, { status: 503 })
  if (!(request.headers.get('Content-Type') ?? '').includes('application/json')) {
    return json({ error: 'expected json' }, { status: 415 })
  }
  const raw = await request.text()
  if (raw.length > MAX_BYTES) return json({ error: 'too large' }, { status: 413 })

  let body: { section?: unknown; value?: unknown }
  try {
    body = JSON.parse(raw)
  } catch {
    return json({ error: 'bad json' }, { status: 400 })
  }
  if (!isSection(body.section)) return json({ error: 'unknown section' }, { status: 400 })

  if (body.value === null) {
    await env.DB.prepare('DELETE FROM site_content WHERE key = ?').bind(body.section).run()
    return json({ ok: true, section: body.section, value: null })
  }
  if (typeof body.value !== 'object' || Array.isArray(body.value)) {
    return json({ error: 'value must be an object or null' }, { status: 400 })
  }

  const now = new Date().toISOString()
  await env.DB.prepare(
    `INSERT INTO site_content (key, value, updated_at) VALUES (?1, ?2, ?3)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  )
    .bind(body.section, JSON.stringify(body.value), now)
    .run()
  return json({ ok: true, section: body.section, value: body.value, updated_at: now })
}
