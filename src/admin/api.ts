// Thin client for the Pages Functions admin API. Cookie-based session (HttpOnly).

export class ApiError extends Error {
  status: number
  /** Per-field messages from a 422 (invalid input). */
  fields: Record<string, string>
  constructor(status: number, message: string, fields: Record<string, string> = {}) {
    super(message)
    this.status = status
    this.fields = fields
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
  const data = (await res.json()) as T & { error?: string; fields?: Record<string, string> }
  if (!res.ok) throw new ApiError(res.status, data.error ?? `request failed (${res.status})`, data.fields ?? {})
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

/* ---- direct sales (admin > sales) ---- */

export type SalesConfig = { db: boolean; bucket: boolean; links: boolean; email: boolean; stripe: boolean; webhook: boolean }
export type SaleStatus = 'draft' | 'awaiting_payment' | 'paid' | 'cancelled' | 'refunded' | 'disputed'
export type SaleSummary = {
  id: string
  order: string
  created_at: string
  customer_name: string
  customer_email: string
  beat_title: string
  beats: number
  license_name: string
  amount: string
  /** the amount as shown everywhere: "$50.00 · Zelle", "Free", "Forearm Tattoo", "$0.00 · Venmo"; null = no amount stated */
  paid_text: string | null
  method_label: string
  status: SaleStatus
  access: 'open' | 'revoked' | 'closed'
}
/** The list's status filters (server: FILTERS in functions/api/admin/sales). */
export type SaleFilter = 'all' | 'draft' | 'awaiting' | 'paid' | 'revoked' | 'closed'
export type SaleListRow = SaleSummary & {
  filter: Exclude<SaleFilter, 'all'>
  /** the first beat's cover art as an admin-only thumbnail (display only), or null */
  cover_url: string | null
}
export type SaleList = { config: SalesConfig; status: SaleFilter; counts: Record<SaleFilter, number>; sales: SaleListRow[] }
export type Sale = SaleSummary & {
  /** a real sale that can never be deleted (the server refuses too) */
  protected: boolean
  beat_ref: string | null
  license_type: string
  license_version: number
  license_terms: string
  custom_terms: string
  notes: string
  amount_cents: number
  amount_omitted: boolean
  payment_method: string
  payment_label: string
  payment_ref: string
  paid_at: string | null
  stripe_link_id: string | null
  email_count: number
  email_sent_at: string | null
  email_error: string | null
  download_url: string | null
  payment_url: string | null
  warnings: string[]
}
export type SlotName = 'mp3' | 'stems' | 'artwork'
export type SaleFile = {
  id: string
  kind: string
  filename: string
  size: number
  status: 'uploading' | 'ready'
  downloads: number
  last_download_at: string | null
  created_at: string
  item_id: string | null
  slot: SlotName | null
  /** admin-only thumbnail URL for image artwork (cookie-checked); null for anything else */
  preview_url: string | null
}
export type SaleItem = {
  id: string
  position: number
  beat_title: string
  beat_ref: string | null
  license_type: string
  license_name: string
  license_version: number
  license_terms: string
  custom_terms: string
  /** display-only value of a traded beat, in cents (crossed out on the receipt next to "$0 / trade"); null = none */
  value_cents: number | null
  files: SaleFile[]
}
export type SaleEvent = { at: string; type: string; detail: string }
export type SaleDetail = { sale: Sale; items: SaleItem[]; files: SaleFile[]; events: SaleEvent[]; config: SalesConfig; warnings?: string[]; email?: { sent: boolean; error: string | null }; duplicated_from?: string; files_copied?: number }
export type LicenseTemplate = { type: string; name: string; body: string; version: number; updated_at: string | null; builtIn: boolean }
export type NewSaleItem = { beat_title: string; beat_ref: string; license_type: string; custom_terms: string; value_price: string }
export type NewSale = {
  customer_name: string
  customer_email: string
  items: NewSaleItem[]
  amount: string
  payment_method: string
  payment_label: string
  notes: string
}

const jsonInit = (method: string, data: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
const S = '/api/admin/sales'

export const salesApi = {
  list: (q: string, status: SaleFilter = 'all') => {
    const p = new URLSearchParams()
    if (q) p.set('q', q)
    if (status !== 'all') p.set('status', status)
    const qs = p.toString()
    return call<SaleList>(`${S}${qs ? `?${qs}` : ''}`)
  },
  create: (v: NewSale) => call<SaleDetail>(S, jsonInit('POST', v)),
  get: (id: string) => call<SaleDetail>(`${S}/${id}`),
  patch: (id: string, v: { customer_email?: string; notes?: string; custom_terms?: Record<string, string>; value_price?: Record<string, string>; amount?: string; payment_method?: string; payment_label?: string }) => call<SaleDetail>(`${S}/${id}`, jsonInit('PATCH', v)),
  action: (id: string, action: 'record-payment' | 'stripe-link' | 'resend' | 'new-link' | 'revoke' | 'cancel', data: unknown = {}) =>
    call<SaleDetail>(`${S}/${id}/${action}`, jsonInit('POST', data)),
  licenses: () => call<{ templates: LicenseTemplate[] }>(`${S}/licenses`),
  saveLicense: (type: string, name: string, body: string) => call<{ templates: LicenseTemplate[] }>(`${S}/licenses/${type}`, jsonInit('PUT', { name, body })),
  deleteFile: (id: string, fid: string) => call<{ ok: true }>(`${S}/${id}/files/${fid}`, { method: 'DELETE' }),
  /** a new draft copied from this sale (files only when asked) */
  duplicate: (id: string, includeFiles: boolean) => call<SaleDetail>(`${S}/${id}/duplicate`, jsonInit('POST', { include_files: includeFiles })),
  /** delete for good: the server wants the order number typed back */
  remove: (id: string, confirm: string) => call<{ ok: true; deleted: string; files: { removed: number; kept_shared: number } }>(`${S}/${id}`, jsonInit('DELETE', { confirm })),

  /** Chunked upload: start, send each part (raw bytes), then complete. onProgress gets 0..1. */
  upload: async (id: string, file: File, onProgress: (p: number) => void, to: { item_id?: string; slot?: SlotName } = {}) => {
    const start = await call<{ file: { id: string }; partSize: number; parts: number }>(`${S}/${id}/files`, jsonInit('POST', { filename: file.name, size: file.size, ...to }))
    const fid = start.file.id
    const parts: { partNumber: number; etag: string }[] = []
    try {
      for (let n = 1; n <= start.parts; n++) {
        const blob = file.slice((n - 1) * start.partSize, Math.min(file.size, n * start.partSize))
        const r = await call<{ partNumber: number; etag: string }>(`${S}/${id}/files/${fid}/parts/${n}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: blob,
        })
        parts.push({ partNumber: r.partNumber, etag: r.etag })
        onProgress(n / start.parts)
      }
      await call<{ ok: true }>(`${S}/${id}/files/${fid}/complete`, jsonInit('POST', { parts }))
    } catch (e) {
      // leave nothing half-uploaded behind (the server already dropped it if the type check failed)
      await call(`${S}/${id}/files/${fid}`, { method: 'DELETE' }).catch(() => undefined)
      throw e
    }
  },
}
