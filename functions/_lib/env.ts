export interface Env {
  DB?: D1Database
  MEDIA_BUCKET?: R2Bucket
  ADMIN_PASSWORD?: string
}

export const SECTIONS = ['home', 'beats', 'music', 'sounds', 'about', 'contact', 'settings'] as const
export type Section = (typeof SECTIONS)[number]

export function isSection(v: unknown): v is Section {
  return typeof v === 'string' && (SECTIONS as readonly string[]).includes(v)
}

export function json(data: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers)
  headers.set('Content-Type', 'application/json; charset=utf-8')
  if (!headers.has('Cache-Control')) headers.set('Cache-Control', 'no-store')
  return new Response(JSON.stringify(data), { ...init, headers })
}

export async function readAll(db: D1Database): Promise<Record<string, unknown>> {
  const { results } = await db.prepare('SELECT key, value FROM site_content').all<{ key: string; value: string }>()
  const out: Record<string, unknown> = {}
  for (const row of results ?? []) {
    if (!isSection(row.key)) continue
    try {
      out[row.key] = JSON.parse(row.value)
    } catch {
      // ignore a corrupt row, public site falls back to defaults
    }
  }
  return out
}
