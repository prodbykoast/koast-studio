// Resend sender shared by the contact form and direct-sales delivery emails.
// Plain fetch to the Resend API (no SDK). Returns null on success, else a short error string.

export type OutgoingEmail = {
  from: string
  to: string
  subject: string
  text: string
  html?: string
  replyTo?: string
  /** Resend Idempotency-Key: the same key within 24h never sends twice. */
  idempotencyKey?: string
}

/** Only a localhost base is honoured (tests): production always talks to the real API. */
export function localBase(v: string | undefined, fallback: string): string {
  if (v && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(v.replace(/\/+$/, ''))) return v.replace(/\/+$/, '')
  return fallback
}

export async function sendResend(key: string, m: OutgoingEmail, base?: string): Promise<{ error: string | null; id?: string }> {
  const headers: Record<string, string> = { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }
  if (m.idempotencyKey) headers['Idempotency-Key'] = m.idempotencyKey.slice(0, 256)
  try {
    const res = await fetch(`${localBase(base, 'https://api.resend.com')}/emails`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        from: m.from,
        to: [m.to],
        ...(m.replyTo ? { reply_to: m.replyTo } : {}),
        subject: m.subject.slice(0, 200),
        text: m.text,
        ...(m.html ? { html: m.html } : {}),
      }),
    })
    if (res.ok) {
      const data = (await res.json().catch(() => ({}))) as { id?: string }
      return { error: null, id: data.id }
    }
    return { error: `resend ${res.status}: ${(await res.text()).slice(0, 200)}` }
  } catch (e) {
    return { error: `resend unreachable: ${String(e).slice(0, 200)}` }
  }
}
