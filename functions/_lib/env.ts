export interface Env {
  DB?: D1Database
  MEDIA_BUCKET?: R2Bucket
  ADMIN_PASSWORD?: string
  /** Resend API key: when set, contact messages are also emailed. */
  RESEND_API_KEY?: string
  /** Direct sales (admin > sales, docs/direct-sales.md). Private bucket for purchased files. */
  DELIVERIES_BUCKET?: R2Bucket
  /** Secret that download links are derived from (HMAC). Rotating it replaces every link on the next resend. */
  DELIVERY_LINK_SECRET?: string
  /** Stripe restricted key (Products, Prices, Payment Links: write) and the webhook signing secret. */
  STRIPE_SECRET_KEY?: string
  STRIPE_WEBHOOK_SECRET?: string
  /** Tests only: point Stripe / Resend calls at a local mock. Ignored unless it is a localhost URL. */
  STRIPE_API_BASE?: string
  RESEND_API_BASE?: string
  /** Pages static assets (the built site), for rendering pages from the built HTML. */
  ASSETS: Fetcher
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

/** The public copy of the overrides: the contact destination address never leaves the server. */
export function publicContent(all: Record<string, unknown>): Record<string, unknown> {
  const c = all.contact
  if (!c || typeof c !== 'object' || Array.isArray(c)) return all
  const { email: _hidden, ...rest } = c as Record<string, unknown>
  void _hidden
  return { ...all, contact: rest }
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
