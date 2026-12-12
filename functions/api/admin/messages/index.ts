// GET /api/admin/messages -> newest first (auth: _middleware)
import { json, type Env } from '../../../_lib/env'

export type MessageRow = { id: number; name: string; email: string; message: string; created_at: string; read: number; emailed: number; email_error: string | null }

export const onRequestGet: PagesFunction<Env> = async ({ env }) => {
  if (!env.DB) return json({ error: 'database not configured (DB binding missing)' }, { status: 503 })
  try {
    const { results } = await env.DB.prepare('SELECT id, name, email, message, created_at, read, emailed, email_error FROM contact_messages ORDER BY created_at DESC, id DESC LIMIT 500').all<MessageRow>()
    return json({ messages: results ?? [], email: !!env.RESEND_API_KEY })
  } catch {
    return json({ error: 'messages table missing: apply migrations/0002_contact_messages.sql' }, { status: 503 })
  }
}
