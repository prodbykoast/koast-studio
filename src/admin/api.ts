// Thin client for the Pages Functions admin API. Cookie-based session (HttpOnly).

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response
  try {
    res = await fetch(path, { credentials: 'same-origin', ...init })
  } catch {
    throw new ApiError(0, 'network error. check your connection.')
  }
  const isJson = (res.headers.get('Content-Type') ?? '').includes('application/json')
  if (!isJson) {
    // e.g. `npm run dev` / static hosting without Functions answers with index.html
    throw new ApiError(res.status === 200 ? 501 : res.status, 'admin api not available here. functions are not running (use wrangler pages dev or the deployed site).')
  }
  const data = (await res.json()) as T & { error?: string }
  if (!res.ok) throw new ApiError(res.status, data.error ?? `request failed (${res.status})`)
  return data
}

export type Message = { id: number; name: string; email: string; message: string; created_at: string; read: number; emailed: number; email_error: string | null }

export const api = {
  session: () => call<{ ok: true; db: boolean; media: boolean }>('/api/admin/session'),
  login: (password: string) =>
    call<{ ok: true }>('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    }),
  logout: () => call<{ ok: true }>('/api/admin/logout', { method: 'POST' }),
  content: () => call<Record<string, unknown>>('/api/admin/content'),
  save: (section: string, value: unknown) =>
    call<{ ok: true }>('/api/admin/content', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ section, value }),
    }),
  messages: () => call<{ messages: Message[]; email: boolean }>('/api/admin/messages'),
  markRead: (id: number, read: boolean) =>
    call<{ ok: true }>(`/api/admin/messages/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ read }),
    }),
  deleteMessage: (id: number) => call<{ ok: true }>(`/api/admin/messages/${id}`, { method: 'DELETE' }),
  upload: (file: File, kind: 'video' | 'image' | 'favicon') => {
    const form = new FormData()
    form.append('kind', kind)
    form.append('file', file)
    return call<{ ok: true; url: string }>('/api/admin/upload', { method: 'POST', body: form })
  },
}
