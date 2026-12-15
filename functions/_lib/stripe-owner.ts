// Which Stripe objects are Koast's. The Stripe account is shared with MAKE WAVS, so account webhooks deliver both
// sites' events to both endpoints. Koast tags everything it creates (product, price, payment link, and through the
// link the checkout session and payment intent) with KOAST_METADATA; the webhook ignores what is positively someone
// else's. See docs/direct-sales.md ("shared stripe account").

/** The metadata Koast puts on every Stripe object it creates (in addition to sale_id and order). */
export const KOAST_APP = 'koast'
export const KOAST_METADATA = { app: KOAST_APP } as const

/** Metadata keys another app may use to name itself. Any of them set to something that isn't Koast = foreign. */
const APP_KEYS = ['app', 'source', 'site', 'store', 'brand', 'platform', 'shop'] as const
const KOAST_NAMES = new Set(['koast', 'koast.studio', 'koast-studio', 'koast_studio', 'koaststudio'])

type Meta = Record<string, unknown>

/** The app a metadata object names, lowercased, or null when it names none. */
export function appOf(meta: unknown): string | null {
  if (!meta || typeof meta !== 'object') return null
  for (const k of APP_KEYS) {
    const v = (meta as Meta)[k]
    if (typeof v === 'string' && v.trim()) return v.trim().toLowerCase()
  }
  return null
}

/** The other app this metadata belongs to (e.g. "makewavs"), or null if it is Koast's or names no app. */
export function foreignApp(meta: unknown): string | null {
  const app = appOf(meta)
  return app && !KOAST_NAMES.has(app) ? app : null
}

/** Form-encoded Stripe params for KOAST_METADATA under a prefix, e.g. "metadata" or "payment_intent_data[metadata]". */
export function koastParams(prefix: string): Record<string, string> {
  return Object.fromEntries(Object.entries(KOAST_METADATA).map(([k, v]) => [`${prefix}[${k}]`, v]))
}
