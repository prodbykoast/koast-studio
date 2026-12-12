// Contact form: validation, rate limit, storage and email (Resend). Server-only: the destination
// address lives here and in the admin-saved contact section, and is never sent to the browser.

export const DEFAULT_CONTACT_TO = 'koastmgmt@gmail.com'
export const FROM = 'koast.studio <contact@koast.studio>'

export const LIMITS = { name: 120, email: 254, message: 5000 }
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export type ContactInput = { name: string; email: string; message: string }

/** Field errors keyed by field, or null when valid. Lengths are checked after trimming. */
export function validate(raw: unknown): { value: ContactInput | null; errors: Partial<Record<keyof ContactInput, string>> } {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
  const name = str(o.name).replace(/[\r\n]+/g, ' ')
  const email = str(o.email)
  const message = str(o.message).replace(/\r\n/g, '\n')
  const errors: Partial<Record<keyof ContactInput, string>> = {}
  if (!name) errors.name = 'name is required.'
  else if (name.length > LIMITS.name) errors.name = `keep it under ${LIMITS.name} characters.`
  if (!email) errors.email = 'email is required.'
  else if (email.length > LIMITS.email || !EMAIL_RE.test(email) || /[\r\n,;<>]/.test(email)) errors.email = 'enter a valid email.'
  if (!message) errors.message = 'message is required.'
  else if (message.length > LIMITS.message) errors.message = `keep it under ${LIMITS.message} characters.`
  return { value: Object.keys(errors).length ? null : { name, email, message }, errors }
}

export async function ipHash(ip: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`koast-contact:${ip}`))
  return [...new Uint8Array(d)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Where messages go: the address saved in admin (contact section), else the built-in one. */
export async function destination(db: D1Database | undefined): Promise<string> {
  if (!db) return DEFAULT_CONTACT_TO
  try {
    const row = await db.prepare("SELECT value FROM site_content WHERE key = 'contact'").first<{ value: string }>()
    const email = row ? (JSON.parse(row.value) as { email?: unknown }).email : undefined
    if (typeof email === 'string' && EMAIL_RE.test(email.trim())) return email.trim()
  } catch {
    // fall through
  }
  return DEFAULT_CONTACT_TO
}

/** Send through Resend. Returns null on success, else a short error. */
export async function sendEmail(key: string, to: string, m: ContactInput): Promise<string | null> {
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: FROM,
        to: [to],
        reply_to: m.email,
        subject: `koast.studio: message from ${m.name}`.slice(0, 200),
        text: `${m.message}\n\n${m.name}\n${m.email}\n\nsent from the contact form on koast.studio. reply to answer ${m.name} directly.`,
      }),
    })
    if (res.ok) return null
    return `resend ${res.status}: ${(await res.text()).slice(0, 200)}`
  } catch (e) {
    return `resend unreachable: ${String(e).slice(0, 200)}`
  }
}
