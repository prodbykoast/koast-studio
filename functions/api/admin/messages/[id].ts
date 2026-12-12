// PATCH  /api/admin/messages/:id {read: boolean}
// DELETE /api/admin/messages/:id
import { json, type Env } from '../../../_lib/env'

const idOf = (p: string | string[]) => {
  const n = Number(Array.isArray(p) ? p[0] : p)
  return Number.isInteger(n) && n > 0 ? n : null
}

export const onRequestPatch: PagesFunction<Env> = async ({ request, env, params }) => {
  if (!env.DB) return json({ error: 'database not configured' }, { status: 503 })
  const id = idOf(params.id)
  if (!id) return json({ error: 'bad id' }, { status: 400 })
  let body: { read?: unknown }
  try {
    body = await request.json()
  } catch {
    return json({ error: 'bad json' }, { status: 400 })
  }
  if (typeof body.read !== 'boolean') return json({ error: 'read must be true or false' }, { status: 400 })
  const r = await env.DB.prepare('UPDATE contact_messages SET read = ?1 WHERE id = ?2').bind(body.read ? 1 : 0, id).run()
  if (!r.meta.changes) return json({ error: 'not found' }, { status: 404 })
  return json({ ok: true, id, read: body.read })
}

export const onRequestDelete: PagesFunction<Env> = async ({ env, params }) => {
  if (!env.DB) return json({ error: 'database not configured' }, { status: 503 })
  const id = idOf(params.id)
  if (!id) return json({ error: 'bad id' }, { status: 400 })
  const r = await env.DB.prepare('DELETE FROM contact_messages WHERE id = ?1').bind(id).run()
  if (!r.meta.changes) return json({ error: 'not found' }, { status: 404 })
  return json({ ok: true, id })
}
