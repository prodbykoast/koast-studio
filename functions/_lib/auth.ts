// Single-password admin auth. No accounts, no server-side session store.
// Session token = base64url(payload) + "." + base64url(HMAC-SHA256(ADMIN_PASSWORD, payload)).
// Changing ADMIN_PASSWORD invalidates every existing session.

export const COOKIE_NAME = 'koast_admin'
export const SESSION_SECONDS = 60 * 60 * 24 * 7 // 7 days

const enc = new TextEncoder()

function b64url(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let s = ''
  for (const b of arr) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromB64url(s: string): Uint8Array {
  const pad = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)
  const bin = atob(pad)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

async function hmac(key: string, data: string): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(data)))
}

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i]
  return diff === 0
}

/** Timing-safe string compare: HMAC both sides with a random key, compare fixed-length digests. */
export async function safeEqual(a: string, b: string): Promise<boolean> {
  const key = b64url(crypto.getRandomValues(new Uint8Array(32)))
  const [ha, hb] = await Promise.all([hmac(key, a), hmac(key, b)])
  return equalBytes(ha, hb)
}

export async function createToken(secret: string): Promise<string> {
  const payload = b64url(enc.encode(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS })))
  const sig = b64url(await hmac(secret, payload))
  return `${payload}.${sig}`
}

export async function verifyToken(token: string | null, secret: string): Promise<boolean> {
  if (!token) return false
  const [payload, sig] = token.split('.')
  if (!payload || !sig) return false
  let sigBytes: Uint8Array
  try {
    sigBytes = fromB64url(sig)
  } catch {
    return false
  }
  if (!equalBytes(await hmac(secret, payload), sigBytes)) return false
  try {
    const { exp } = JSON.parse(new TextDecoder().decode(fromB64url(payload))) as { exp?: number }
    return typeof exp === 'number' && exp > Date.now() / 1000
  } catch {
    return false
  }
}

export function getCookie(request: Request, name: string): string | null {
  const header = request.headers.get('Cookie')
  if (!header) return null
  for (const part of header.split(';')) {
    const i = part.indexOf('=')
    if (i === -1) continue
    if (part.slice(0, i).trim() === name) return part.slice(i + 1).trim()
  }
  return null
}

export function sessionCookie(token: string): string {
  return `${COOKIE_NAME}=${token}; Path=/api/admin; Max-Age=${SESSION_SECONDS}; HttpOnly; Secure; SameSite=Strict`
}

export function clearCookie(): string {
  return `${COOKIE_NAME}=; Path=/api/admin; Max-Age=0; HttpOnly; Secure; SameSite=Strict`
}
