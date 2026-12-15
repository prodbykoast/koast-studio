import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { ApiError, salesApi, type LicenseTemplate, type NewSale, type NewSaleItem, type SaleDetail, type SaleFile, type SaleFilter, type SaleItem, type SaleList, type SalesConfig, type SlotName } from './api.ts'
import { Field, labelClass, Pair, Problem, Select } from './ui.tsx'
import { ABOUT_TAB, Crumbs } from './nav.tsx'

// admin > sales: direct sales / beat delivery. Several beats per sale, each with its own files (MP3, stems,
// artwork) and license. Not a content section: no save bar. Server: functions/api/admin/sales. Docs: docs/direct-sales.md

const LICENSES = [
  { value: 'lease', label: 'lease' },
  { value: 'unlimited', label: 'unlimited' },
  { value: 'exclusive', label: 'exclusive' },
  { value: 'sync', label: 'sync' },
  { value: 'custom', label: 'custom' },
]
const METHODS = [
  { value: 'stripe', label: 'stripe link' },
  { value: 'apple_pay', label: 'apple pay' },
  { value: 'zelle', label: 'zelle' },
  { value: 'venmo', label: 'venmo' },
  { value: 'other', label: 'other' },
  { value: 'free', label: 'free' },
]
const STATUS: Record<string, string> = {
  draft: 'draft',
  awaiting_payment: 'awaiting payment',
  paid: 'paid',
  cancelled: 'cancelled',
  refunded: 'refunded',
  disputed: 'disputed',
}
// every slot is optional: a sale can go out with any mix of files, or none (license only, after a confirm)
const SLOTS: { slot: SlotName; label: string; accept: string; exts: string[] }[] = [
  { slot: 'mp3', label: 'mp3', accept: '.mp3,audio/mpeg', exts: ['mp3'] },
  { slot: 'stems', label: 'stems', accept: '.zip,application/zip', exts: ['zip'] },
  { slot: 'artwork', label: 'cover art', accept: '.jpg,.jpeg,.png,image/jpeg,image/png', exts: ['jpg', 'jpeg', 'png'] },
]
const LABEL_MAX = 40

const when = (iso: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(d).toLowerCase()
}
const day = (iso: string) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(d).toLowerCase()
}
/** Cents as the receipt shows them: "$1,250.00". */
const usd = (cents: number) => `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const mb = (n: number) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(2)} gb` : n >= 1024 ** 2 ? `${(n / 1024 ** 2).toFixed(1)} mb` : `${Math.max(1, Math.round(n / 1024))} kb`)
const firstName = (n: string) => n.trim().split(/\s+/)[0] ?? n
const extOf = (name: string) => (name.match(/\.([a-z0-9]+)$/i)?.[1] ?? '').toLowerCase()
/** A local file the artwork slot can show before it is uploaded (the same types the slot takes). */
const isPreviewable = (f: File | undefined): f is File => !!f && (['image/jpeg', 'image/png'].includes(f.type) || ['jpg', 'jpeg', 'png'].includes(extOf(f.name)))

/** An object URL for a local file, revoked when the file changes or the component goes away. */
function useObjectUrl(file: File | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!file) return setUrl(null)
    const u = URL.createObjectURL(file)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [file])
  return url
}

type ThumbSrc = { src: string; alt: string }

/**
 * Fixed-size artwork thumbnail. The tile is always there while a thumbnail is wanted, so nothing moves: the image
 * fades in once loaded; while loading, or if it can't load, the tile stays empty (never a broken-image icon).
 */
function Thumb({ src, alt, size = 48 }: ThumbSrc & { size?: 40 | 48 }) {
  // one Thumb per src (callers key it by src), so the state never carries over from another image
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading')
  // an image that finished before React saw it (cache, blob:) still counts
  const seen = useCallback((img: HTMLImageElement | null) => {
    if (img?.complete) setState(img.naturalWidth > 0 ? 'ok' : 'error')
  }, [])
  return (
    <span className="sale-thumb" data-size={size} data-state={state} aria-hidden={state === 'error' || undefined}>
      {state !== 'error' && (
        <img ref={seen} src={src} alt={alt} width={size} height={size} decoding="async" draggable={false} onLoad={() => setState('ok')} onError={() => setState('error')} />
      )}
    </span>
  )
}
const pad2 = (n: number) => String(n).padStart(2, '0')

type View = { kind: 'list'; flash?: string } | { kind: 'new' } | { kind: 'sale'; id: string; flash?: string[] } | { kind: 'licenses' }
type Fail = (e: unknown, set: (m: string) => void) => void

/** The sales screen lives in the url too, so back / forward and reloads land where you were:
 *  #sales (the list), #sales/new, #sales/licenses, #sales/<sale id>. */
const hashFor = (v: View) => (v.kind === 'list' ? '#sales' : v.kind === 'new' ? '#sales/new' : v.kind === 'licenses' ? '#sales/licenses' : `#sales/${encodeURIComponent(v.id)}`)
const viewFromHash = (): View | null => {
  const [tab, sub] = window.location.hash.replace(/^#/, '').split('/')
  if (tab !== 'sales') return null
  if (!sub) return { kind: 'list' }
  if (sub === 'new') return { kind: 'new' }
  if (sub === 'licenses') return { kind: 'licenses' }
  return { kind: 'sale', id: decodeURIComponent(sub) }
}
/** Open the sales list on a status filter (the overview's shortcuts). */
export function openSalesFilter(f: SaleFilter) {
  try {
    if (f === 'all') sessionStorage.removeItem(FILTER_KEY)
    else sessionStorage.setItem(FILTER_KEY, f)
  } catch {
    /* storage off: the list opens on its last filter */
  }
  window.location.hash = 'sales'
}

/** Set while an open sale has edits that aren't saved; anything that would leave it asks first. */
const unsavedSale = { current: '' }
/** True when it's fine to leave the open sale (nothing unsaved, or the admin said so). */
export function leaveSale(): boolean {
  if (!unsavedSale.current) return true
  if (!window.confirm(`${unsavedSale.current} has unsaved changes. leave without saving them?`)) return false
  unsavedSale.current = ''
  return true
}

export default function Sales({ hidden, onExpired }: { hidden: boolean; onExpired: () => void }) {
  const [view, setViewState] = useState<View>(() => viewFromHash() ?? { kind: 'list' })
  const [order, setOrder] = useState('')
  const viewRef = useRef(view)
  viewRef.current = view
  // every move inside sales goes through here: asks before dropping unsaved edits, and keeps the url in step
  const setView = useCallback((v: View, opts: { replace?: boolean; force?: boolean } = {}) => {
    if (!opts.force && !leaveSale()) return
    unsavedSale.current = ''
    viewRef.current = v // before the url changes: its hashchange must see this screen as the current one
    setViewState(v)
    const h = hashFor(v)
    if (window.location.hash !== h) {
      if (opts.replace) window.location.replace(h)
      else window.location.hash = h
    }
  }, [])
  // back / forward (or a link) changed the url: follow it, unless that would drop unsaved edits
  useEffect(() => {
    const on = () => {
      const v = viewFromHash()
      if (!v) return
      const cur = viewRef.current
      if (hashFor(v) === hashFor(cur)) return // same screen: keep its notice
      if (!leaveSale()) {
        window.location.replace(hashFor(cur))
        return
      }
      viewRef.current = v
      setViewState(v)
    }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  const fail = useCallback<Fail>(
    (e, set) => {
      if (e instanceof ApiError && e.status === 401) return onExpired()
      set(e instanceof Error ? e.message : 'request failed')
    },
    [onExpired],
  )

  return (
    <section id="admin-sales" data-tab="sales" hidden={hidden} aria-labelledby="admin-sales-h" className="admin-section">
      <div className="admin-head">
        <Crumbs
          trail={[
            { label: 'overview', href: '#overview' },
            { label: 'business' },
            ...(view.kind === 'list' ? [{ label: 'sales' }] : [{ label: 'sales', href: '#sales', onClick: () => setView({ kind: 'list' }) }, { label: view.kind === 'new' ? 'new sale' : view.kind === 'licenses' ? 'licenses' : order || 'sale' }]),
          ]}
        />
      </div>
      <div className="mb-10 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div>
          <h2 id="admin-sales-h" className="t-headline" tabIndex={-1}>
            {view.kind === 'new' ? 'new sale.' : view.kind === 'licenses' ? 'licenses.' : view.kind === 'sale' ? 'sale.' : 'sales.'}
          </h2>
          {view.kind === 'list' && <p className="admin-blurb">{ABOUT_TAB.sales.blurb}</p>}
          {view.kind === 'new' && <p className="admin-blurb">fill in who it’s for and what they’re getting, then save it as a draft. nothing is sent or charged until you say so.</p>}
          {view.kind === 'licenses' && <p className="admin-blurb">the license text each new sale starts from. changing one never changes a sale already made.</p>}
        </div>
        <nav className="flex flex-wrap items-center gap-x-5 gap-y-2" aria-label="sales">
          {view.kind !== 'list' && (
            <button type="button" className="sale-link" onClick={() => setView({ kind: 'list' })}>
              ← all sales
            </button>
          )}
          {view.kind !== 'licenses' && (
            <button type="button" className="sale-link" onClick={() => setView({ kind: 'licenses' })}>
              licenses
            </button>
          )}
          {view.kind !== 'new' && (
            <button type="button" className={`${view.kind === 'list' ? 'btn-solid' : 'btn-line'} admin-mini`} onClick={() => setView({ kind: 'new' })}>
              new sale
            </button>
          )}
        </nav>
      </div>
      {!hidden && view.kind === 'list' && <SalesList fail={fail} flash={view.flash} open={(id) => setView({ kind: 'sale', id })} />}
      {!hidden && view.kind === 'new' && <NewSaleForm fail={fail} created={(id, flash) => setView({ kind: 'sale', id, flash })} />}
      {!hidden && view.kind === 'sale' && (
        <SaleView
          key={view.id}
          id={view.id}
          flash={view.flash}
          fail={fail}
          opened={(id, flash) => setView({ kind: 'sale', id, flash })}
          deleted={(msg) => setView({ kind: 'list', flash: msg }, { replace: true, force: true })}
          onOrder={setOrder}
        />
      )}
      {!hidden && view.kind === 'licenses' && <Licenses fail={fail} />}
    </section>
  )
}

/* ---- building blocks: a hairline, a small label, then the content ---- */

/** A minimize / expand state kept for this browser session (sessionStorage), keyed per card. */
function useMinimized(key: string | null): [boolean, () => void] {
  const read = () => {
    try {
      return key ? sessionStorage.getItem(`koast-sales-min:${key}`) === '1' : false
    } catch {
      return false
    }
  }
  const [min, setMin] = useState(read)
  const toggle = () =>
    setMin((m) => {
      try {
        if (key) {
          if (m) sessionStorage.removeItem(`koast-sales-min:${key}`)
          else sessionStorage.setItem(`koast-sales-min:${key}`, '1')
        }
      } catch {
        /* storage off: still toggles for this view */
      }
      return !m
    })
  return [min, toggle]
}

type Collapse = { minimized: boolean; toggle: () => void; summary?: ReactNode }

function Block({ label, aside, collapse, children }: { label: string; aside?: ReactNode; collapse?: Collapse; children: ReactNode }) {
  const id = useId()
  const min = !!collapse?.minimized
  return (
    <div className="sale-block" data-minimized={min || undefined}>
      <div className={`${min ? '' : 'mb-5 '}flex items-center justify-between gap-4`}>
        <h3 className="t-label flex min-w-0 items-baseline gap-3">
          <span className="flex-none">{label}</span>
          {min && collapse?.summary && <span className="t-small min-w-0 truncate tracking-normal normal-case text-mute">{collapse.summary}</span>}
        </h3>
        <span className="flex flex-none items-center gap-4">
          {!min && aside}
          {collapse && (
            <button type="button" className="sale-x" aria-expanded={!min} aria-controls={id} aria-label={`${min ? 'expand' : 'minimize'} ${label}`} onClick={collapse.toggle}>
              {min ? 'expand' : 'minimize'}
            </button>
          )}
        </span>
      </div>
      {/* minimized content stays mounted (hidden), so nothing typed into it is lost */}
      <div id={id} hidden={min}>
        {children}
      </div>
    </div>
  )
}

function Note({ children }: { children: ReactNode }) {
  return <p className="t-small text-dim lowercase">{children}</p>
}

/* ---- what still needs setting up ---- */

function Setup({ config }: { config: SalesConfig }) {
  const missing: string[] = []
  if (!config.bucket) missing.push('DELIVERIES_BUCKET')
  if (!config.links) missing.push('DELIVERY_LINK_SECRET')
  if (!config.email) missing.push('RESEND_API_KEY')
  if (!config.stripe) missing.push('STRIPE_SECRET_KEY')
  if (config.stripe && !config.webhook) missing.push('STRIPE_WEBHOOK_SECRET')
  if (!missing.length) return null
  return (
    <p className="t-small mb-8 border-l-2 border-line pl-3 text-dim">
      <span className="lowercase">not set up: </span>
      {missing.join(' · ')}
    </p>
  )
}

/* ---- history + search ---- */

const FILTERS: { value: SaleFilter; label: string; empty: string }[] = [
  { value: 'all', label: 'all', empty: 'no sales yet.' },
  { value: 'draft', label: 'drafts', empty: 'no drafts.' },
  { value: 'awaiting', label: 'awaiting payment', empty: 'nothing awaiting payment.' },
  { value: 'paid', label: 'paid', empty: 'no paid sales.' },
  { value: 'revoked', label: 'revoked', empty: 'nothing revoked.' },
  { value: 'closed', label: 'cancelled / refunded', empty: 'nothing cancelled or refunded.' },
]
const FILTER_KEY = 'koast-sales-filter'
/** The list shows at most this many rows (the server's LIMIT in GET /api/admin/sales). */
const LIST_CAP = 200
const readFilter = (): SaleFilter => {
  try {
    const v = sessionStorage.getItem(FILTER_KEY)
    return FILTERS.some((f) => f.value === v) ? (v as SaleFilter) : 'all'
  } catch {
    return 'all'
  }
}

function SalesList({ fail, open, flash }: { fail: Fail; open: (id: string) => void; flash?: string }) {
  const [q, setQ] = useState('')
  // the status filter, kept for this browser session (back from a sale lands on the same filter)
  const [status, setStatusState] = useState<SaleFilter>(readFilter)
  const setStatus = (f: SaleFilter) => {
    setStatusState(f)
    try {
      if (f === 'all') sessionStorage.removeItem(FILTER_KEY)
      else sessionStorage.setItem(FILTER_KEY, f)
    } catch {
      /* storage off: the filter still applies to this view */
    }
  }
  const [data, setData] = useState<SaleList | null>(null)
  const [err, setErr] = useState('')
  const id = useId()

  useEffect(() => {
    let live = true
    const t = window.setTimeout(
      () =>
        salesApi
          .list(q.trim(), status)
          .then((d) => live && (setData(d), setErr('')))
          .catch((e) => live && fail(e, setErr)),
      q ? 250 : 0,
    )
    return () => {
      live = false
      window.clearTimeout(t)
    }
  }, [q, status, fail])

  // the rows on screen belong to the filter they were fetched for (no flash of the old filter's rows)
  const shown = data && data.status === status ? data : null
  const empty = FILTERS.find((f) => f.value === status)?.empty ?? 'no sales.'
  return (
    <div>
      {data && <Setup config={data.config} />}
      {flash && (
        <p className="t-small mb-6 text-bone lowercase" role="status" data-flash="list">
          {flash}
        </p>
      )}
      <label htmlFor={id} className={labelClass}>
        search
      </label>
      <input id={id} type="search" value={q} placeholder="name, email, beat or order" autoComplete="off" spellCheck={false} onChange={(e) => setQ(e.target.value)} className="field max-w-xl" />
      <div className="sale-filters mt-6" role="group" aria-label="filter sales by status">
        {FILTERS.map((f) => {
          const n = data?.counts[f.value]
          return (
            <button key={f.value} type="button" className="sale-chip" data-filter={f.value} aria-pressed={status === f.value} onClick={() => setStatus(f.value)}>
              <span>{f.label}</span>
              {n !== undefined && <span className="sale-chip-n tabular-nums">{n}</span>}
            </button>
          )
        })}
      </div>
      {err && <Problem>{err}</Problem>}
      {!shown && !err && <p className="mt-6 text-mute lowercase">loading…</p>}
      {shown && shown.sales.length === 0 && <p className="mt-8 text-mute lowercase">{q ? 'nothing matches.' : empty}</p>}
      {shown && shown.sales.length >= LIST_CAP && (
        <p className="t-small mt-6 text-dim lowercase" data-list-cap>
          showing the latest {LIST_CAP}. search by name, email, beat or order number to find an older sale.
        </p>
      )}
      {shown && shown.sales.length > 0 && (
        <ul className="mt-6 border-t border-line" aria-label="sales">
          {shown.sales.map((s) => (
            <li key={s.id} className="border-b border-line" data-sale={s.order}>
              <button type="button" className="sale-row" onClick={() => open(s.id)} aria-label={`open ${s.order}, ${s.customer_name}`}>
                <span className="flex min-w-0 items-center gap-3">
                  {/* the first beat's cover art, display only: a small fixed square, cropped to fit, never stretched */}
                  {s.cover_url ? <Thumb key={s.cover_url} src={s.cover_url} alt="" size={40} /> : <span className="sale-thumb" data-size={40} data-state="none" aria-hidden="true" />}
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-bone">{s.customer_name}</span>
                    <span className="t-small block truncate text-mute">
                      {s.beat_title}
                      {s.beats > 1 ? ` + ${s.beats - 1} more` : ` · ${s.license_name.toLowerCase()}`}
                    </span>
                  </span>
                </span>
                <span className="text-right">
                  <span className="block text-bone tabular-nums">{listAmount(s.paid_text)}</span>
                  <span className="t-small block whitespace-nowrap text-dim">
                    {s.access === 'revoked' ? 'revoked' : (STATUS[s.status] ?? s.status)} · {day(s.created_at)}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** The list's amount column: "$50.00", "free", "$0.00", the Other label ("Forearm Tattoo"), or "no amount". */
function listAmount(paid: string | null): string {
  if (paid === null) return 'no amount'
  if (paid === 'Free') return 'free'
  return paid.startsWith('$') ? paid.split(' · ')[0] : paid
}

/** One sale's payment line in the admin: same rule as the receipt (paid_text), method lowercased; blank = "no amount". */
function paidWithText(sale: { paid_text: string | null; method_label: string; payment_method: string }): string {
  const m = sale.method_label.toLowerCase()
  if (sale.payment_method === 'free') return 'free'
  if (sale.paid_text === null) return `no amount · ${m}`
  return sale.payment_method === 'other' ? sale.paid_text : sale.paid_text.replace(` · ${sale.method_label}`, ` · ${m}`)
}

/** One-line beat summary for a minimized card. Cover art is shown, not counted as a file. */
function beatSummary(title: string, license: string, files: number, cover: boolean, terms = false): string {
  return [title, license, files ? `${files} file${files > 1 ? 's' : ''}` : '', cover ? 'cover' : '', terms ? 'custom terms' : ''].filter(Boolean).join(' · ')
}

/* ---- drop slots: drag a file in, or click to browse ---- */

function Slot({
  slot,
  label,
  preview,
  accept,
  exts,
  name,
  meta,
  progress,
  disabled,
  onFile,
  onClear,
}: {
  slot: SlotName
  label: string
  /** artwork: a thumbnail of the just-picked local file (instant, before upload) or else of the stored image */
  preview?: { file?: File; src?: string | null; alt: string } | null
  accept: string
  exts: string[]
  name?: string
  meta?: string
  progress?: number | null
  disabled?: boolean
  onFile: (f: File) => void
  onClear?: () => void
}) {
  const id = useId()
  const local = useObjectUrl(isPreviewable(preview?.file) ? preview?.file : undefined)
  const src = local ?? preview?.src ?? null
  const thumb: ThumbSrc | null = preview && src ? { src, alt: preview.alt } : null
  const [over, setOver] = useState(false)
  const [bad, setBad] = useState('')
  const busy = progress !== undefined && progress !== null
  const take = (f: File | undefined) => {
    if (!f || disabled || busy) return
    if (!exts.includes(extOf(f.name))) {
      setBad(`${exts.map((e) => `.${e}`).join(' / ')} only`)
      return
    }
    setBad('')
    onFile(f)
  }
  return (
    <div className="flex min-w-0 flex-col">
      <label
        htmlFor={id}
        className="sale-slot flex-1"
        data-slot={slot}
        data-over={over || undefined}
        data-filled={name ? true : undefined}
        data-disabled={disabled || busy || undefined}
        onDragOver={(e) => {
          e.preventDefault()
          if (!disabled) setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          take(e.dataTransfer.files?.[0])
        }}
      >
        <span className="flex items-baseline justify-between gap-2">
          <span className="t-label text-mute">{label}</span>
          {!name && <span className="t-small text-dim">{slot === 'artwork' ? 'display only' : 'optional'}</span>}
        </span>
        <span className="mt-auto block min-w-0">
          {busy ? (
            <span className="flex min-w-0 items-center gap-3">
              {thumb && <Thumb key={thumb.src} {...thumb} />}
              <span className="block min-w-0 flex-1">
                <span className="t-small block truncate text-bone">{name}</span>
                <span className="sale-bar" aria-hidden="true">
                  <span style={{ width: `${Math.round((progress ?? 0) * 100)}%` }} />
                </span>
              </span>
            </span>
          ) : name ? (
            <span className="flex min-w-0 items-center gap-3">
              {thumb && <Thumb key={thumb.src} {...thumb} />}
              <span className="block min-w-0">
                <span className="t-small block truncate text-bone">{name}</span>
                {meta && <span className="t-small block text-dim">{meta}</span>}
              </span>
            </span>
          ) : (
            <span className="t-small block text-dim">drop or browse</span>
          )}
        </span>
        <input
          id={id}
          type="file"
          accept={accept}
          className="sr-only"
          disabled={disabled || busy}
          aria-label={`${label} file${name ? `: ${name}` : ''}`}
          onChange={(e) => {
            take(e.currentTarget.files?.[0])
            e.currentTarget.value = ''
          }}
        />
      </label>
      <div className="flex min-h-7 items-center justify-between gap-2">
        {bad ? <span className="t-small text-bone lowercase">{bad}</span> : busy ? <span className="t-small text-dim tabular-nums">{Math.round((progress ?? 0) * 100)}%</span> : <span />}
        <span className="flex items-center gap-4">
          {name && onClear && !busy && !disabled && (
            <button type="button" className="sale-x" onClick={onClear} aria-label={`remove ${name}`}>
              remove
            </button>
          )}
        </span>
      </div>
    </div>
  )
}

/* ---- new sale ---- */

type Draft = NewSaleItem & { key: number; files: Partial<Record<SlotName, File>>; terms: boolean }
let draftKey = 0
const blankItem = (): Draft => ({ key: ++draftKey, beat_title: '', beat_ref: '', license_type: 'lease', custom_terms: '', value_price: '', files: {}, terms: false })
// a new sale starts on a stripe link (the usual way to get paid); the other methods are one pick away
const BLANK = { customer_name: '', customer_email: '', amount: '', payment_method: 'stripe', payment_label: '', notes: '' }
type Fields = typeof BLANK

/* ---- autosave: the unsaved new-sale form, kept on this device until the sale is created or discarded ---- */

// v1: bump if the shape changes (an older shape is dropped, not half-restored)
export const AUTOSAVE_KEY = 'koast-sales-new:v1'
const AUTOSAVE_TTL = 7 * 24 * 3600 * 1000
type Saved = {
  v: 1
  at: number
  fields: Fields
  items: { beat_title: string; beat_ref: string; license_type: string; custom_terms: string; value_price?: string; terms: boolean; files: string[] }[]
}

/** Nothing worth keeping: the blank form (files alone count: their names are kept to say what to add again). */
const isBlank = (fields: Fields, items: Draft[]) =>
  (Object.keys(BLANK) as (keyof Fields)[]).every((k) => fields[k].trim() === BLANK[k]) &&
  items.length === 1 &&
  !items[0].beat_title.trim() &&
  !items[0].beat_ref.trim() &&
  items[0].license_type === 'lease' &&
  !items[0].custom_terms.trim() &&
  !items[0].value_price.trim() &&
  !Object.values(items[0].files).some(Boolean)

function readSaved(): Saved | null {
  try {
    const raw = localStorage.getItem(AUTOSAVE_KEY)
    if (!raw) return null
    const d = JSON.parse(raw) as Saved
    const ok =
      d?.v === 1 &&
      typeof d.at === 'number' &&
      Date.now() - d.at < AUTOSAVE_TTL &&
      d.fields &&
      (Object.keys(BLANK) as (keyof Fields)[]).every((k) => typeof d.fields[k] === 'string') &&
      Array.isArray(d.items) &&
      d.items.length >= 1 &&
      d.items.length <= 10 &&
      d.items.every((it) => it && typeof it.beat_title === 'string' && typeof it.license_type === 'string' && LICENSES.some((l) => l.value === it.license_type))
    if (!ok || !METHODS.some((m) => m.value === d.fields.payment_method)) {
      localStorage.removeItem(AUTOSAVE_KEY) // stale (too old) or not ours: drop it rather than restore half a form
      return null
    }
    return d
  } catch {
    return null
  }
}
const clearSaved = () => {
  try {
    localStorage.removeItem(AUTOSAVE_KEY)
  } catch {
    /* storage off: nothing was kept */
  }
}
const ago = (t: number) => {
  const m = Math.round((Date.now() - t) / 60000)
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`
}

function NewSaleForm({ fail, created }: { fail: Fail; created: (id: string, flash: string[]) => void }) {
  // a form left unsaved (reload, another tab, all sales and back) comes back as it was; files can't be kept
  const [saved] = useState(readSaved)
  const [v, setV] = useState<Fields>(() => (saved ? { ...BLANK, ...saved.fields } : BLANK))
  const [items, setItems] = useState<Draft[]>(() =>
    saved
      ? saved.items.map((it) => ({ ...blankItem(), beat_title: it.beat_title, beat_ref: it.beat_ref ?? '', license_type: it.license_type, custom_terms: it.custom_terms ?? '', value_price: typeof it.value_price === 'string' ? it.value_price : '', terms: !!it.terms }))
      : [blankItem()],
  )
  const lostFiles = saved ? saved.items.flatMap((it) => (Array.isArray(it.files) ? it.files : [])) : []
  const [restored, setRestored] = useState<{ at: number; files: string[] } | null>(saved ? { at: saved.at, files: lostFiles } : null)
  const [savedAt, setSavedAt] = useState<number | null>(saved?.at ?? null)
  // once the sale is created the draft is gone for good: no late save may bring it back
  const done = useRef(false)
  const latest = useRef({ v, items })
  latest.current = { v, items }
  const persist = useCallback(() => {
    if (done.current) return
    const { v, items } = latest.current
    if (isBlank(v, items)) {
      clearSaved()
      setSavedAt(null)
      return
    }
    const d: Saved = {
      v: 1,
      at: Date.now(),
      fields: v,
      items: items.map((it) => ({
        beat_title: it.beat_title,
        beat_ref: it.beat_ref,
        license_type: it.license_type,
        custom_terms: it.custom_terms,
        value_price: it.value_price,
        terms: it.terms,
        files: Object.values(it.files)
          .filter((f): f is File => !!f)
          .map((f) => f.name),
      })),
    }
    try {
      localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(d))
      setSavedAt(d.at)
    } catch {
      /* storage full or off: the form still works, it just isn't kept */
    }
  }, [])
  // save shortly after each change, and right away when the page is hidden / reloaded or the form goes away
  useEffect(() => {
    const t = window.setTimeout(persist, 400)
    return () => window.clearTimeout(t)
  }, [v, items, persist])
  useEffect(() => {
    window.addEventListener('pagehide', persist)
    return () => {
      window.removeEventListener('pagehide', persist)
      persist()
    }
  }, [persist])
  const discard = () => {
    if (!window.confirm('discard this unsaved sale? the form starts over.')) return
    clearSaved()
    setV(BLANK)
    setItems([blankItem()])
    setRestored(null)
    setSavedAt(null)
  }
  // beats minimized in this form (the inputs stay mounted while minimized, so nothing is lost)
  const [mins, setMins] = useState<Set<number>>(() => new Set())
  const toggleMin = (k: number) => setMins((m) => (m.has(k) ? new Set([...m].filter((x) => x !== k)) : new Set([...m, k])))
  const [fields, setFields] = useState<Record<string, string>>({})
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState('')
  const [prog, setProg] = useState<Record<string, number>>({})
  const set = (k: keyof typeof v) => (x: string) => setV((o) => ({ ...o, [k]: x, ...(k === 'payment_method' && x === 'free' ? { amount: '0' } : {}) }))
  const setItem = (key: number, patch: Partial<Draft>) => setItems((list) => list.map((it) => (it.key === key ? { ...it, ...patch } : it)))

  const submit = async () => {
    setBusy('saving draft…')
    setErr('')
    setFields({})
    const payload: NewSale = {
      ...v,
      items: items.map(({ beat_title, beat_ref, license_type, custom_terms, value_price }) => ({ beat_title, beat_ref, license_type, custom_terms, value_price })),
    }
    let d: SaleDetail
    try {
      d = await salesApi.create(payload)
      // the sale exists: the autosaved form is spent (a reload must not offer to create it twice)
      done.current = true
      clearSaved()
    } catch (e) {
      // not saved: say so, and keep the form (and its copy on this device) exactly as it was
      if (e instanceof ApiError && e.status === 422) {
        setErr('draft not saved: check the marked fields.')
        setFields(e.fields)
      } else fail(e, (m) => setErr(`draft not saved: ${m}`))
      setBusy('')
      return
    }
    // the sale exists now: send each staged file to its beat and slot
    const problems: string[] = []
    for (const [i, it] of items.entries()) {
      const target = d.items[i]
      if (!target) continue
      for (const { slot } of SLOTS) {
        const f = it.files[slot]
        if (!f) continue
        const k = `${it.key}:${slot}`
        setBusy('uploading…')
        try {
          await salesApi.upload(d.sale.id, f, (p) => setProg((o) => ({ ...o, [k]: p })), { item_id: target.id, slot })
        } catch (e) {
          fail(e, (m) => problems.push(`${f.name}: ${m}`))
        }
      }
    }
    created(d.sale.id, [`draft saved as ${d.sale.order}. nothing was sent and it isn’t paid: review it, then get paid below.`, ...(d.warnings ?? []), ...problems])
  }

  const other = v.payment_method === 'other'
  return (
    <form
      className="grid gap-12"
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        if (!busy) submit()
      }}
    >
      {restored && (
        <div className="sale-restored" role="status" data-autosave="restored">
          <p className="t-small text-bone lowercase">restored your unsaved sale from {ago(restored.at)}. nothing has been created yet.</p>
          {restored.files.length > 0 && <p className="t-small mt-1 text-dim lowercase">files aren’t kept: add {restored.files.join(', ')} again.</p>}
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
            <button type="button" className="sale-link" onClick={() => setRestored(null)}>
              ok
            </button>
            <button type="button" className="sale-x" onClick={discard}>
              discard and start over
            </button>
          </div>
        </div>
      )}
      <Block label="customer">
        <Pair>
          <Field label="name" value={v.customer_name} onChange={set('customer_name')} problem={fields.customer_name} />
          <Field label="email" type="email" inputMode="email" value={v.customer_email} onChange={set('customer_email')} problem={fields.customer_email} />
        </Pair>
      </Block>

      <div className="grid gap-12">
        {items.map((it, i) => {
          const f = (k: string) => fields[`items.${i}.${k}`]
          const needsTerms = it.license_type === 'custom' || it.license_type === 'sync'
          return (
            <Block
              key={it.key}
              label={`beat ${pad2(i + 1)}`}
              collapse={{
                minimized: mins.has(it.key),
                toggle: () => toggleMin(it.key),
                summary: beatSummary(it.beat_title.trim() || 'untitled', it.license_type, (['mp3', 'stems'] as const).filter((k) => it.files[k]).length, !!it.files.artwork),
              }}
              aside={
                items.length > 1 ? (
                  <button type="button" className="sale-x" disabled={!!busy} onClick={() => setItems((l) => l.filter((x) => x.key !== it.key))} aria-label={`remove beat ${i + 1}`}>
                    remove
                  </button>
                ) : undefined
              }
            >
              <div className="grid gap-6" data-beat={i + 1}>
                <div className="grid gap-6 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,0.9fr)]">
                  <Field label="title" value={it.beat_title} onChange={(x) => setItem(it.key, { beat_title: x })} problem={f('beat_title')} />
                  <Field label="beatstars id" value={it.beat_ref} onChange={(x) => setItem(it.key, { beat_ref: x })} problem={f('beat_ref')} placeholder="optional" />
                  <Select label="license" value={it.license_type} options={LICENSES} onChange={(x) => setItem(it.key, { license_type: x })} />
                </div>
                <div className="grid gap-6 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1.9fr)]" data-value-price={i + 1}>
                  <Field
                    label="value price (optional)"
                    inputMode="decimal"
                    value={it.value_price}
                    onChange={(x) => setItem(it.key, { value_price: x })}
                    problem={f('value_price')}
                    placeholder="e.g. 250"
                    hint="for a trade: on a $0 receipt it shows crossed out, then “$0 / trade”. not shown on a paid receipt. doesn’t change what’s charged."
                  />
                </div>
                <div className="grid gap-x-4 gap-y-1 sm:grid-cols-3">
                  {SLOTS.map((s) => (
                    <Slot
                      key={s.slot}
                      slot={s.slot}
                      label={s.label}
                      preview={s.slot === 'artwork' ? { file: it.files.artwork, alt: `cover art for ${it.beat_title.trim() || `beat ${i + 1}`}` } : null}
                      accept={s.accept}
                      exts={s.exts}
                      name={it.files[s.slot]?.name}
                      meta={it.files[s.slot] ? mb(it.files[s.slot]!.size) : undefined}
                      progress={prog[`${it.key}:${s.slot}`] ?? null}
                      disabled={!!busy && busy !== 'uploading…'}
                      onFile={(file) => setItem(it.key, { files: { ...it.files, [s.slot]: file } })}
                      onClear={() => setItem(it.key, { files: { ...it.files, [s.slot]: undefined } })}
                    />
                  ))}
                </div>
                {needsTerms || it.terms ? (
                  <Field label={needsTerms ? 'custom terms' : 'custom terms (optional)'} textarea rows={4} value={it.custom_terms} onChange={(x) => setItem(it.key, { custom_terms: x })} problem={f('custom_terms')} />
                ) : (
                  <button type="button" className="sale-link justify-self-start" onClick={() => setItem(it.key, { terms: true })}>
                    + custom terms
                  </button>
                )}
              </div>
            </Block>
          )
        })}
        {fields.items && <Problem>{fields.items}</Problem>}
        {items.length < 10 && (
          <button type="button" className="btn-line admin-mini justify-self-start" disabled={!!busy} onClick={() => setItems((l) => [...l, blankItem()])}>
            + add beat
          </button>
        )}
      </div>

      <Block label="payment">
        <div className="grid gap-6 sm:grid-cols-3">
          <Select label="method" value={v.payment_method} options={METHODS} onChange={set('payment_method')} />
          <Field label={items.length > 1 ? 'order total (usd)' : 'amount (usd)'} inputMode="decimal" value={v.amount} onChange={set('amount')} problem={fields.amount} placeholder={v.payment_method === 'stripe' ? '50' : 'optional'} />
          {other && <Field label="paid as" value={v.payment_label} onChange={(x) => set('payment_label')(x.slice(0, LABEL_MAX))} problem={fields.payment_label} placeholder="e.g. forearm tattoo" />}
        </div>
      </Block>

      <Block label="notes">
        <Field label="private" textarea rows={3} value={v.notes} onChange={set('notes')} problem={fields.notes} />
      </Block>

      <div className="flex flex-wrap items-center gap-4 border-t border-line pt-8">
        <button type="submit" className="btn-solid" disabled={!!busy} data-save-draft>
          {busy || 'save draft'}
        </button>
        <span className="sr-only" aria-live="polite">
          {busy === 'saving draft…' ? 'saving draft' : err}
        </span>
        {err && (
          <span className="t-small text-bone lowercase" data-save-state="error">
            {err}
          </span>
        )}
        {!busy && savedAt !== null && (
          <span className="t-small ml-auto flex items-center gap-4 text-dim lowercase" data-autosave="saved" data-save-state="unsaved">
            not saved yet · kept on this device
            {!restored && (
              <button type="button" className="sale-x" onClick={discard}>
                discard
              </button>
            )}
          </span>
        )}
      </div>
    </form>
  )
}

/* ---- one sale ---- */

function share(text: string, url: string) {
  const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> }
  return nav.share ? nav.share({ text, url }).catch(() => undefined) : undefined
}

function LinkBox({ label, url, message }: { label: string; url: string; message: string }) {
  const [copied, setCopied] = useState(false)
  const id = useId()
  const canShare = typeof navigator !== 'undefined' && 'share' in navigator
  const body = `${message} ${url}`
  return (
    <div className="min-w-0">
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <input id={id} readOnly value={url} className="field select-all" onFocus={(e) => e.currentTarget.select()} />
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          className="btn-line admin-mini"
          onClick={() =>
            navigator.clipboard
              ?.writeText(url)
              .then(() => (setCopied(true), window.setTimeout(() => setCopied(false), 1600)))
              .catch(() => undefined)
          }
        >
          {copied ? 'copied' : 'copy'}
        </button>
        {canShare && (
          <button type="button" className="btn-line admin-mini" onClick={() => share(message, url)}>
            share
          </button>
        )}
        <a className="btn-line admin-mini" href={`sms:?&body=${encodeURIComponent(body)}`}>
          imessage
        </a>
      </div>
    </div>
  )
}

function BeatFiles({ saleId, item, editable, delivered = false, canUpload, fail, done }: { saleId: string; item: SaleItem; editable: boolean; delivered?: boolean; canUpload: boolean; fail: Fail; done: () => void }) {
  const [prog, setProg] = useState<Partial<Record<SlotName, { name: string; p: number; file: File }>>>({})
  const [err, setErr] = useState('')
  const ready = item.files.filter((f) => f.status === 'ready')
  const loose = item.files.filter((f) => !f.slot || f.status !== 'ready')
  const inSlot = (s: SlotName) => ready.filter((f) => f.slot === s).at(-1)

  const upload = async (slot: SlotName, file: File) => {
    setErr('')
    setProg((o) => ({ ...o, [slot]: { name: file.name, p: 0, file } }))
    try {
      await salesApi.upload(saleId, file, (p) => setProg((o) => ({ ...o, [slot]: { name: file.name, p, file } })), { item_id: item.id, slot })
    } catch (e) {
      fail(e, (m) => setErr(`${file.name}: ${m}`))
    }
    setProg((o) => ({ ...o, [slot]: undefined }))
    done()
  }
  const remove = async (f: SaleFile) => {
    if (!window.confirm(`remove ${f.filename}?`)) return
    try {
      await salesApi.deleteFile(saleId, f.id)
      done()
    } catch (e) {
      fail(e, setErr)
    }
  }

  return (
    <div className="grid gap-3">
      <div className="grid gap-x-4 gap-y-1 sm:grid-cols-3">
        {SLOTS.map((s) => {
          const f = inSlot(s.slot)
          const p = prog[s.slot]
          return (
            <Slot
              key={s.slot}
              slot={s.slot}
                      label={s.label}
              preview={s.slot === 'artwork' && (p?.file || f?.preview_url) ? { file: p?.file, src: f?.preview_url, alt: `cover art for ${item.beat_title}` } : null}
              accept={s.accept}
              exts={s.exts}
              name={p?.name ?? f?.filename}
              meta={f ? `${mb(f.size)}${s.slot === 'artwork' ? '' : f.downloads ? ` · ${f.downloads}× downloaded` : delivered ? ' · not downloaded yet' : ''}` : undefined}
              progress={p ? p.p : null}
              disabled={!canUpload}
              onFile={(file) => upload(s.slot, file)}
              onClear={f && editable ? () => remove(f) : undefined}
            />
          )
        })}
      </div>
      {loose.length > 0 && (
        <ul className="border-t border-line">
          {loose.map((f) => (
            <li key={f.id} className="flex items-center justify-between gap-3 border-b border-line py-3">
              <span className="min-w-0">
                <span className="t-small block truncate text-bone">{f.filename}</span>
                <span className="t-small text-dim">
                  {f.kind} · {mb(f.size)}
                  {f.status === 'uploading' ? ' · unfinished' : ''}
                  {f.downloads ? ` · ${f.downloads}× downloaded` : ''}
                </span>
              </span>
              {(editable || f.status === 'uploading') && (
                <button type="button" className="sale-x" onClick={() => remove(f)} aria-label={`remove ${f.filename}`}>
                  remove
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {err && <Problem>{err}</Problem>}
    </div>
  )
}

// what the yes button says, by action (the question above it carries the detail)
const YES: Record<string, string> = { stripe: 'make the link', pay: 'send', 'new-link': 'make a new link', revoke: 'revoke', cancel: 'cancel the sale', terms: 'clear' }

/**
 * An in-page confirm (a modal <dialog>): works where native confirm() is suppressed, keeps focus inside, Escape or
 * "go back" says no. Same look as the rest of the admin.
 */
/** Confirms that undo something (revoke, cancel, a new link, clearing terms): focus starts on "go back", so a stray
 *  enter never does it. */
const CAREFUL = new Set(['revoke', 'cancel', 'new-link', 'terms'])

function Confirm({ text, yes, careful = false, onYes, onNo }: { text: string; yes: string; careful?: boolean; onYes: () => void; onNo: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const yesBtn = useRef<HTMLButtonElement>(null)
  const backBtn = useRef<HTMLButtonElement>(null)
  const id = useId()
  useEffect(() => {
    const d = ref.current
    if (!d || d.open) return
    try {
      d.showModal()
    } catch {
      d.setAttribute('open', '') // no modal support: still shown, in place
    }
    // showModal focuses the first button on its own: put focus where it belongs (after it)
    ;(careful ? backBtn : yesBtn).current?.focus()
  }, [careful])
  return (
    <dialog
      ref={ref}
      className="sale-confirm"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault()
        onNo()
      }}
    >
      <p id={id} className="whitespace-pre-line text-bone lowercase">
        {text}
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <button ref={yesBtn} type="button" className="btn-solid" onClick={onYes}>
          {yes}
        </button>
        <button ref={backBtn} type="button" className="btn-line" onClick={onNo}>
          go back
        </button>
      </div>
    </dialog>
  )
}

function SaleView({ id, flash, fail, opened, deleted, onOrder }: { id: string; flash?: string[]; fail: Fail; opened: (id: string, flash: string[]) => void; deleted: (msg: string) => void; onOrder?: (order: string) => void }) {
  const [d, setD] = useState<SaleDetail | null>(null)
  const [err, setErr] = useState('')
  const [note, setNote] = useState<string[]>(flash ?? [])
  const [busy, setBusy] = useState('')
  const [notes, setNotes] = useState<string | null>(null)
  const [email, setEmail] = useState<string | null>(null)
  const [editingPay, setEditingPay] = useState(false)
  // explicit save: what the customer / notes edits are right now (unsaved until the save goes through)
  const [saveState, setSaveState] = useState<{ kind: 'idle' | 'saving' | 'saved' | 'error'; at?: number; msg?: string }>({ kind: 'idle' })
  const [dupFiles, setDupFiles] = useState(false)
  const [removing, setRemoving] = useState(false)
  const dirty = email !== null || notes !== null
  const orderNo = d?.sale.order ?? ''
  useEffect(() => onOrder?.(orderNo), [orderNo, onOrder])
  // tell the sales screen (and the admin's tabs) there's something unsaved here
  useEffect(() => {
    unsavedSale.current = dirty ? orderNo || 'this sale' : ''
    return () => {
      unsavedSale.current = ''
    }
  }, [dirty, orderNo])
  // leaving with unsaved edits asks first (nothing is presented as saved that isn't)
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const load = useCallback(() => {
    salesApi
      .get(id)
      .then((x) => (setD(x), setErr('')))
      .catch((e) => fail(e, setErr))
  }, [id, fail])
  useEffect(load, [load])

  // Asked in the page, never with window.confirm: browsers that don't show native dialogs (in-app browsers, "block
  // dialogs from this site") make confirm() return false at once, so the button did nothing at all (KST-759: a
  // no-files stripe sale, the one case that asks first).
  const [ask, setAsk] = useState<{ label: string; text: string; run: () => Promise<SaleDetail> } | null>(null)
  const act = async (label: string, run: () => Promise<SaleDetail>, confirm?: string) => {
    if (confirm) return setAsk({ label, text: confirm, run })
    return go(label, run)
  }
  const go = async (label: string, run: () => Promise<SaleDetail>) => {
    setBusy(label)
    setErr('')
    try {
      const x = await run()
      setD(x)
      setNote(x.email ? [x.email.sent ? `emailed ${x.sale.customer_email}.` : `email not sent: ${x.email.error}`] : [])
    } catch (e) {
      fail(e, setErr)
    } finally {
      setBusy('')
    }
  }

  if (!d) return err ? <Problem>{err}</Problem> : <p className="text-mute lowercase">loading…</p>
  const { sale, items, config } = d
  const first = firstName(sale.customer_name)
  const open = sale.status === 'draft' || sale.status === 'awaiting_payment'
  // beats with no files yet. files are optional: sending without them asks first and goes out license-only
  const bare = items.filter((it) => !it.files.some((f) => f.status === 'ready' && f.kind !== 'artwork')).map((it) => it.beat_title)
  const emptyNote = bare.length === 0 ? '' : items.length > 1 && bare.length < items.length ? `no files on ${bare.map((t) => `“${t}”`).join(', ')}: those beats go out as license only.` : 'no files uploaded: the customer gets the license only.'
  const what = items.length > 1 ? `${items.length} beats` : `“${items[0]?.beat_title ?? sale.beat_title}”`
  // every beat without files: the customer gets the license only, so the messages say license, not files
  const licOnly = bare.length === items.length
  const theirs = licOnly ? (items.length > 1 ? 'licenses' : 'license') : 'files'
  const paidWith = paidWithText(sale)

  return (
    <div className="grid gap-12">
      {ask && (
        <Confirm
          text={ask.text}
          yes={YES[ask.label] ?? 'yes'}
          careful={CAREFUL.has(ask.label)}
          onYes={() => (setAsk(null), void go(ask.label, ask.run))}
          onNo={() => setAsk(null)}
        />
      )}
      <div>
        <Setup config={config} />
        <p className="t-label">
          {sale.order} · {sale.access === 'revoked' ? 'access revoked' : (STATUS[sale.status] ?? sale.status)}
        </p>
        <p className="sale-title mt-3">{sale.customer_name}</p>
        <p className="mt-2 text-mute">
          {paidWith}
          {sale.payment_ref ? ` · ref ${sale.payment_ref}` : ''}
        </p>
        <p className="t-small mt-1 text-dim">
          <span className="break-all">{sale.customer_email}</span> · created {when(sale.created_at)}
          {sale.paid_at ? ` · paid ${when(sale.paid_at)}` : ''}
        </p>
      </div>

      {(sale.warnings.length > 0 || note.length > 0 || err) && (
        <div className="grid gap-1">
          {[...sale.warnings, ...note].map((w) => (
            <Problem key={w}>{w}</Problem>
          ))}
          {err && <Problem>{err}</Problem>}
        </div>
      )}

      {sale.status === 'draft' && (
        <Block label="get paid">
          <EditPayment sale={sale} count={items.length} busy={busy} setBusy={setBusy} done={(x) => (setD(x), setNote([]))} fail={fail} onEditing={setEditingPay} />
          {/* while the amount / method is being edited, nothing can be sent or linked at the old one */}
          {editingPay ? null : sale.payment_method === 'stripe' ? (
            <button
              type="button"
              className="btn-solid"
              disabled={!!busy}
              onClick={() => act('stripe', () => salesApi.action(sale.id, 'stripe-link', bare.length ? { no_files: true } : {}), emptyNote ? `${emptyNote} make the link anyway?` : undefined)}
            >
              {busy === 'stripe' ? 'making link…' : `stripe link · ${sale.amount}`}
            </button>
          ) : (
            // keyed by the payment, so an edit above resets the "paid with" pick to the new method
            <RecordPayment key={`${sale.payment_method}:${sale.payment_label ?? ''}:${sale.amount_cents}`} sale={sale} busy={busy} emptyNote={emptyNote} act={act} />
          )}
          {emptyNote && (
            <div className="mt-3">
              <Note>{emptyNote} files are optional.</Note>
            </div>
          )}
        </Block>
      )}

      {sale.status === 'awaiting_payment' && (
        <Block label="waiting for payment">
          <div className="grid gap-8">
            {sale.payment_url && (
              <LinkBox label="payment link" url={sale.payment_url} message={`hey ${first}, here's the payment link for ${what} (${sale.amount}). once it clears, your ${theirs} hit${theirs === 'license' ? 's' : ''} your email:`} />
            )}
            <details className="sale-more">
              <summary>paid another way</summary>
              <div className="mt-5">
                <RecordPayment sale={sale} busy={busy} emptyNote={emptyNote} act={act} />
              </div>
            </details>
          </div>
        </Block>
      )}

      {sale.status === 'paid' && (
        <Block label="delivery" aside={<span className="t-small text-dim">{sale.email_count ? `emailed ${sale.email_count}× · ${when(sale.email_sent_at)}` : 'not emailed'}</span>}>
          <div className="grid gap-5">
            {sale.download_url ? <LinkBox label="download link" url={sale.download_url} message={`hey ${first}, your ${theirs} for ${what} ${theirs === 'license' ? 'is' : 'are'} ready:`} /> : <Note>{sale.access === 'revoked' ? 'access revoked.' : 'no working link.'}</Note>}
            {sale.email_error && <Problem>last email error: {sale.email_error}</Problem>}
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-line admin-mini" disabled={!!busy || sale.access !== 'open'} onClick={() => act('resend', () => salesApi.action(sale.id, 'resend'))}>
                {busy === 'resend' ? 'sending…' : 'resend email'}
              </button>
              <button type="button" className="btn-line admin-mini" disabled={!!busy} onClick={() => act('new-link', () => salesApi.action(sale.id, 'new-link'), 'make a new link? the current one stops working.')}>
                new link
              </button>
              <button
                type="button"
                className="btn-line admin-mini"
                disabled={!!busy || sale.access !== 'open'}
                onClick={() => act('revoke', () => salesApi.action(sale.id, 'revoke'), 'revoke access? downloads stop until you make a new link.')}
              >
                revoke
              </button>
            </div>
          </div>
        </Block>
      )}

      {items.map((it, i) => (
        <SaleBeat key={it.id} sale={sale} item={it} index={i} count={items.length} open={open} canUpload={config.bucket && (open || sale.status === 'paid')} busy={busy} act={act} fail={fail} load={load} />
      ))}

      <Block label="customer">
        <div className="grid gap-5">
          <Pair>
            <Field label="email" type="email" inputMode="email" value={email ?? sale.customer_email} onChange={(x) => (setEmail(x), setSaveState({ kind: 'idle' }))} />
            <Field label="private notes" textarea rows={2} value={notes ?? sale.notes} onChange={(x) => (setNotes(x), setSaveState({ kind: 'idle' }))} />
          </Pair>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <button
              type="button"
              className={sale.status === 'draft' ? 'btn-solid admin-mini' : 'btn-line admin-mini'}
              data-save-draft={sale.status === 'draft' ? '' : undefined}
              disabled={!!busy || !dirty}
              onClick={async () => {
                // saves the edits only: no email, no payment, no link, the sale stays as it is (a draft stays a draft)
                setBusy('save')
                setSaveState({ kind: 'saving' })
                try {
                  const x = await salesApi.patch(sale.id, { ...(email !== null ? { customer_email: email } : {}), ...(notes !== null ? { notes } : {}) })
                  setD(x)
                  setEmail(null)
                  setNotes(null)
                  setSaveState({ kind: 'saved', at: Date.now() })
                } catch (e) {
                  fail(e, (m) => setSaveState({ kind: 'error', msg: m }))
                } finally {
                  setBusy('')
                }
              }}
            >
              {saveState.kind === 'saving' ? 'saving…' : sale.status === 'draft' ? 'save draft' : 'save'}
            </button>
            <span className="t-small lowercase" role="status" aria-live="polite" data-save-state={saveState.kind === 'idle' ? (dirty ? 'unsaved' : 'clean') : saveState.kind}>
              {saveState.kind === 'saving'
                ? <span className="text-mute">saving…</span>
                : saveState.kind === 'error'
                  ? <span className="text-bone">not saved: {saveState.msg} your edits are still here.</span>
                  : dirty
                    ? <span className="text-bone">unsaved changes</span>
                    : saveState.kind === 'saved'
                      ? <span className="text-mute">{sale.status === 'draft' ? 'draft saved' : 'saved'} · nothing was sent</span>
                      : null}
            </span>
          </div>
        </div>
      </Block>

      <Block label="repeat customer">
        <div className="grid gap-4" data-duplicate>
          <p className="t-small text-mute lowercase">
            a new draft with the same customer, beats, licenses, value prices and payment details. new order number, unpaid, nothing sent. this sale doesn’t change.
          </p>
          <label className="t-small flex items-center gap-3 text-bone lowercase">
            <input type="checkbox" checked={dupFiles} disabled={!!busy || !d.files.some((f) => f.status === 'ready')} onChange={(e) => setDupFiles(e.target.checked)} data-include-files />
            include this sale’s files ({d.files.filter((f) => f.status === 'ready').length})
          </label>
          <button
            type="button"
            className="btn-line admin-mini justify-self-start"
            disabled={!!busy}
            onClick={async () => {
              setBusy('duplicate')
              setErr('')
              try {
                const x = await salesApi.duplicate(sale.id, dupFiles)
                opened(x.sale.id, [
                  `new draft ${x.sale.order}, copied from ${sale.order}${x.files_copied ? ` with ${x.files_copied} file${x.files_copied === 1 ? '' : 's'}` : ', no files'}. review it before sending.`,
                  ...(x.warnings ?? []),
                ])
              } catch (e) {
                fail(e, setErr)
                setBusy('')
              }
            }}
          >
            {busy === 'duplicate' ? 'copying…' : 'duplicate as new draft'}
          </button>
        </div>
      </Block>

      <Block label="timeline">
        <ol className="grid gap-2">
          {d.events.map((e, i) => (
            <li key={i} className="t-small grid gap-x-6 sm:grid-cols-[10rem_1fr]">
              <span className="text-dim tabular-nums">{when(e.at)}</span>
              <span className="text-mute">
                {e.type.replace(/_/g, ' ')}
                {e.detail ? `: ${e.detail}` : ''}
              </span>
            </li>
          ))}
        </ol>
      </Block>

      {sale.status !== 'cancelled' && sale.status !== 'refunded' && (
        <div className="border-t border-line pt-6">
          <button
            type="button"
            className="sale-x"
            disabled={!!busy}
            onClick={() =>
              act(
                'cancel',
                () => salesApi.action(sale.id, 'cancel'),
                sale.status === 'paid'
                  ? 'cancel this paid sale? downloads stop now. nobody is refunded: do that in stripe or yourself.'
                  : sale.status === 'awaiting_payment'
                    ? 'cancel? the stripe link is switched off first.'
                    : 'cancel this draft?',
              )
            }
          >
            {busy === 'cancel' ? 'cancelling…' : 'cancel sale'}
          </button>
        </div>
      )}

      <div className={sale.status !== 'cancelled' && sale.status !== 'refunded' ? '' : 'border-t border-line pt-6'} data-delete>
        {sale.protected ? (
          <p className="t-small text-dim lowercase" data-delete-protected>
            {sale.order} is protected: it can’t be deleted.
          </p>
        ) : (
          <button type="button" className="sale-x" disabled={!!busy} onClick={() => setRemoving(true)}>
            delete sale
          </button>
        )}
      </div>
      {removing && !sale.protected && (
        <DeleteSale
          order={sale.order}
          who={`${sale.customer_name} · ${items.map((it) => it.beat_title).join(', ')}`}
          paid={sale.status === 'paid'}
          files={d.files.length}
          onNo={() => setRemoving(false)}
          onDone={(r) => deleted(`deleted ${r.deleted}. ${r.files.removed} file${r.files.removed === 1 ? '' : 's'} removed from storage${r.files.kept_shared ? `, ${r.files.kept_shared} kept (another sale uses ${r.files.kept_shared === 1 ? 'it' : 'them'})` : ''}.`)}
          fail={fail}
          id={sale.id}
        />
      )}
    </div>
  )
}

/**
 * Delete for good, asked in the page: names the sale, says it can't be undone, and only goes when the order number
 * is typed back (the server checks the same). A failed delete leaves the dialog open with the reason.
 */
function DeleteSale({ id, order, who, paid, files, onNo, onDone, fail }: { id: string; order: string; who: string; paid: boolean; files: number; onNo: () => void; onDone: (r: { deleted: string; files: { removed: number; kept_shared: number } }) => void; fail: Fail }) {
  const ref = useRef<HTMLDialogElement>(null)
  const head = useId()
  const input = useId()
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => {
    const dlg = ref.current
    if (!dlg || dlg.open) return
    try {
      dlg.showModal()
    } catch {
      dlg.setAttribute('open', '')
    }
  }, [])
  const ok = typed.trim().toUpperCase() === order
  return (
    <dialog
      ref={ref}
      className="sale-confirm"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={head}
      data-delete-dialog={order}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) onNo()
      }}
    >
      <p id={head} className="text-bone lowercase">
        delete {order}? {who}.
      </p>
      <p className="t-small mt-3 text-mute lowercase">
        this can’t be undone. the sale, its beats, timeline{files ? ` and its ${files} file${files === 1 ? '' : 's'}` : ''} are removed for good
        {files ? ' (a file another sale still uses is kept)' : ''}.{paid ? ' the customer’s download link stops working.' : ''}
      </p>
      <label htmlFor={input} className="t-small mt-5 block text-mute lowercase">
        type {order} to confirm
      </label>
      {/* a form: enter deletes once the number matches (never before), and only once */}
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          if (!ok || busy) return
          setBusy(true)
          setErr('')
          try {
            onDone(await salesApi.remove(id, order))
          } catch (e2) {
            fail(e2, setErr)
            setBusy(false)
          }
        }}
      >
        <input id={input} className="field mt-2 max-w-xs" value={typed} autoComplete="off" spellCheck={false} onChange={(e) => setTyped(e.target.value)} data-delete-confirm aria-describedby={ok ? undefined : `${input}-why`} />
        {!ok && (
          <p id={`${input}-why`} className="t-small mt-2 text-dim lowercase">
            the delete button turns on once {order} is typed exactly.
          </p>
        )}
        {err && <Problem>{err}</Problem>}
        <div className="mt-6 flex flex-wrap gap-3">
          <button type="submit" className="btn-solid" disabled={!ok || busy}>
            {busy ? 'deleting…' : `delete ${order}`}
          </button>
          <button type="button" className="btn-line" autoFocus disabled={busy} onClick={onNo}>
            go back
          </button>
        </div>
      </form>
    </dialog>
  )
}

/**
 * A draft's amount, method and Other label, editable until a stripe link is made or the payment is recorded. The
 * server restates the license fee to match (and logs the change). Same rules as a new sale.
 */
function EditPayment({ sale, count, busy, setBusy, done, fail, onEditing }: { sale: SaleDetail['sale']; count: number; busy: string; setBusy: (b: string) => void; done: (d: SaleDetail) => void; fail: Fail; onEditing: (on: boolean) => void }) {
  const start = () => ({ amount: sale.amount_omitted ? '' : sale.amount.replace(/^\$/, '').replace(/,/g, ''), payment_method: sale.payment_method, payment_label: sale.payment_label ?? '' })
  const [edit, setEditState] = useState<ReturnType<typeof start> | null>(null)
  const setEdit = (x: ReturnType<typeof start> | null) => {
    setEditState(x)
    onEditing(x !== null)
  }
  const [fields, setFields] = useState<Record<string, string>>({})
  const [err, setErr] = useState('')
  if (!edit)
    return (
      <div className="mb-6 flex flex-wrap items-baseline gap-x-5 gap-y-2" data-payment="view">
        <span className="text-bone">{paidWithText(sale)}</span>
        <button type="button" className="sale-link" disabled={!!busy} onClick={() => (setEdit(start()), setFields({}), setErr(''))}>
          edit amount / method
        </button>
      </div>
    )
  const set = (k: keyof typeof edit) => (x: string) => setEditState((o) => o && { ...o, [k]: k === 'payment_label' ? x.slice(0, LABEL_MAX) : x, ...(k === 'payment_method' && x === 'free' ? { amount: '0' } : {}) })
  const save = async () => {
    setBusy('payment')
    setErr('')
    setFields({})
    try {
      const x = await salesApi.patch(sale.id, { amount: edit.amount, payment_method: edit.payment_method, payment_label: edit.payment_method === 'other' ? edit.payment_label : '' })
      setEdit(null)
      done(x)
    } catch (e) {
      if (e instanceof ApiError && e.status === 422) {
        setErr('check the marked fields.')
        setFields(e.fields)
      } else fail(e, setErr)
    } finally {
      setBusy('')
    }
  }
  return (
    <div className="mb-8 grid gap-5" data-payment="edit">
      <div className="grid gap-6 sm:grid-cols-3">
        <Select label="method" value={edit.payment_method} options={METHODS} onChange={set('payment_method')} />
        <Field label={count > 1 ? 'order total (usd)' : 'amount (usd)'} inputMode="decimal" value={edit.amount} onChange={set('amount')} problem={fields.amount} placeholder={edit.payment_method === 'stripe' ? '50' : 'optional'} />
        {edit.payment_method === 'other' && <Field label="paid as" value={edit.payment_label} onChange={set('payment_label')} problem={fields.payment_label} placeholder="e.g. forearm tattoo" />}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-solid admin-mini" disabled={!!busy} onClick={save}>
          {busy === 'payment' ? 'saving…' : 'save amount / method'}
        </button>
        <button type="button" className="btn-line admin-mini" disabled={!!busy} onClick={() => setEdit(null)}>
          cancel
        </button>
        {err && <span className="t-small text-bone lowercase">{err}</span>}
      </div>
      <Note>the license fee updates to match. once a stripe link is made or the payment is recorded, this locks.</Note>
    </div>
  )
}

function RecordPayment({ sale, busy, emptyNote, act }: { sale: SaleDetail['sale']; busy: string; emptyNote: string; act: (label: string, run: () => Promise<SaleDetail>, confirm?: string) => Promise<void> }) {
  // free means the free method, never just a $0 amount (a $0 or blank sale is recorded with its own method)
  const free = sale.payment_method === 'free'
  const options = METHODS.filter((m) => m.value !== 'stripe' && m.value !== 'free')
  const [method, setMethod] = useState(free ? 'free' : sale.payment_method === 'stripe' || sale.payment_method === 'free' ? 'zelle' : sale.payment_method)
  const [label, setLabel] = useState(sale.payment_label ?? '')
  const [ref, setRef] = useState('')
  const [problem, setProblem] = useState('')
  const other = method === 'other'
  const named = other ? label.trim() || 'other' : (options.find((o) => o.value === method)?.label ?? method)
  return (
    <div className="grid gap-6">
      {!free && (
        <div className="grid gap-6 sm:grid-cols-3">
          <Select label="paid with" value={method} options={options} onChange={setMethod} />
          {other && <Field label="paid as" value={label} onChange={(x) => setLabel(x.slice(0, LABEL_MAX))} problem={problem} placeholder="service" />}
          <Field label="reference" value={ref} onChange={setRef} placeholder="optional" />
        </div>
      )}
      <button
        type="button"
        className="btn-solid justify-self-start"
        disabled={!!busy}
        onClick={() => {
          if (other && !label.trim()) return setProblem('name the payment.')
          setProblem('')
          const priced = !sale.amount_omitted && sale.amount_cents > 0
          const paid = free
            ? ''
            : priced
              ? `got ${sale.amount} by ${named.toLowerCase()}? the files go out now.`
              : `record this ${sale.amount_omitted ? 'unpriced' : `${sale.amount}`} sale as ${other ? `“${label.trim()}”` : named.toLowerCase()}? the files go out now.`
          act(
            'pay',
            () => salesApi.action(sale.id, 'record-payment', { method, payment_ref: ref, ...(other ? { payment_label: label.trim() } : {}), ...(emptyNote ? { no_files: true } : {}) }),
            emptyNote ? `${paid ? `${paid}\n\n` : ''}${emptyNote} send anyway?` : paid || undefined,
          )
        }}
      >
        {busy === 'pay' ? 'sending…' : free ? 'send files' : 'paid · send files'}
      </button>
    </div>
  )
}

type Act = (label: string, run: () => Promise<SaleDetail>, confirm?: string) => Promise<void>

/** One beat on a sale: files, custom terms (editable until the license is delivered), license text. Minimizable. */
function SaleBeat({ sale, item: it, index: i, count, open, canUpload, busy, act, fail, load }: { sale: SaleDetail['sale']; item: SaleItem; index: number; count: number; open: boolean; canUpload: boolean; busy: string; act: Act; fail: Fail; load: () => void }) {
  const [minimized, toggle] = useMinimized(`${sale.id}:${it.id}`)
  const [terms, setTerms] = useState<string | null>(null)
  const [value, setValue] = useState<string | null>(null)
  const [valueProblem, setValueProblem] = useState('')
  // artwork is the cover, not a file the customer gets
  const files = it.files.filter((f) => f.status === 'ready' && f.kind !== 'artwork').length
  const label = count > 1 ? `beat ${pad2(i + 1)}` : 'beat'
  const needsTerms = it.license_type === 'custom' || it.license_type === 'sync'
  const saveTerms = (text: string) =>
    act('terms', async () => {
      const x = await salesApi.patch(sale.id, { custom_terms: { [it.id]: text } })
      setTerms(null)
      return x
    })
  const shownValue = it.value_cents === null || it.value_cents === undefined ? '' : usd(it.value_cents)
  // same rule as the receipt: the crossed-out value + "$0 / trade" only when the sale's total is $0
  const zeroTotal = !!sale.amount_omitted || sale.amount_cents <= 0
  const saveValue = (text: string) =>
    act('value', async () => {
      setValueProblem('')
      try {
        const x = await salesApi.patch(sale.id, { value_price: { [it.id]: text } })
        setValue(null)
        return x
      } catch (e) {
        if (e instanceof ApiError && e.status === 422) setValueProblem(Object.values(e.fields)[0] ?? 'check the amount.')
        throw e
      }
    })
  return (
    <Block
      label={label}
      collapse={{ minimized, toggle, summary: beatSummary(it.beat_title, it.license_name.toLowerCase(), files, it.files.some((f) => f.status === 'ready' && f.kind === 'artwork'), !!it.custom_terms.trim()) }}
      aside={
        <span className="t-small text-dim">
          {it.license_name.toLowerCase()}
        </span>
      }
    >
      <p className="sale-beat">{it.beat_title}</p>
      {it.beat_ref && <p className="t-small mt-1 text-dim">beatstars {it.beat_ref}</p>}
      <div className="mt-6">
        <BeatFiles saleId={sale.id} item={it} editable={open} delivered={sale.status === 'paid'} canUpload={canUpload} fail={fail} done={load} />
      </div>

      <div className="mt-6 grid gap-3" data-terms={it.id}>
        {terms === null && <p className="t-label">custom terms</p>}
        {terms !== null ? (
          <>
            <Field label={`custom terms for ${it.beat_title}`} textarea rows={5} value={terms} onChange={setTerms} placeholder="the deal, in words. these add to the license; where they differ, these apply." />
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" className="btn-solid admin-mini" disabled={!!busy || (needsTerms && !terms.trim())} onClick={() => saveTerms(terms)}>
                {busy === 'terms' ? 'saving…' : 'save terms'}
              </button>
              <button type="button" className="btn-line admin-mini" disabled={!!busy} onClick={() => setTerms(null)}>
                cancel
              </button>
              {!needsTerms && it.custom_terms.trim() && (
                <button type="button" className="sale-x" disabled={!!busy} onClick={() => act('terms', () => salesApi.patch(sale.id, { custom_terms: { [it.id]: '' } }).then((x) => (setTerms(null), x)), 'clear the custom terms? the standard license applies on its own.')}>
                  clear terms
                </button>
              )}
            </div>
            {needsTerms && <Note>a {it.license_type} license needs custom terms.</Note>}
          </>
        ) : (
          <>
            {it.custom_terms.trim() ? (
              <pre className="t-small font-sans break-words whitespace-pre-wrap text-mute">{it.custom_terms}</pre>
            ) : (
              <Note>none. the standard license applies.</Note>
            )}
            {open ? (
              <button type="button" className="sale-link justify-self-start" disabled={!!busy} onClick={() => setTerms(it.custom_terms)}>
                {it.custom_terms.trim() ? 'edit custom terms' : 'add custom terms'}
              </button>
            ) : (
              it.custom_terms.trim() && <Note>locked: the license has been delivered.</Note>
            )}
          </>
        )}
      </div>

      {it.id !== 'main' && (
        <div className="mt-6 grid gap-3" data-value={it.id}>
          {value !== null ? (
            <>
              <Field label={`value price for ${it.beat_title} (optional)`} inputMode="decimal" value={value} onChange={setValue} problem={valueProblem || undefined} placeholder="e.g. 250" hint="blank = none. display only: on a $0 receipt it shows crossed out, then “$0 / trade”; not shown on a paid one." />
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" className="btn-solid admin-mini" disabled={!!busy} onClick={() => saveValue(value)}>
                  {busy === 'value' ? 'saving…' : 'save value price'}
                </button>
                <button type="button" className="btn-line admin-mini" disabled={!!busy} onClick={() => (setValue(null), setValueProblem(''))}>
                  cancel
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="t-label">value price</p>
              {shownValue ? (
                <p className="t-small" data-value-shown>
                  {zeroTotal ? (
                    <>
                      <s>{shownValue}</s> <span className="text-mute">$0 / trade on the receipt</span>
                    </>
                  ) : (
                    <>
                      {shownValue} <span className="text-mute">· kept, not shown: this receipt isn’t $0</span>
                    </>
                  )}
                </p>
              ) : (
                <Note>none.</Note>
              )}
              {open && (
                <div className="flex flex-wrap items-center gap-4">
                  <button type="button" className="sale-link justify-self-start" disabled={!!busy} onClick={() => setValue(shownValue.replace(/^\$/, '').replace(/,/g, ''))}>
                    {shownValue ? 'edit value price' : 'add value price'}
                  </button>
                  {shownValue && (
                    <button type="button" className="sale-x" disabled={!!busy} onClick={() => saveValue('')}>
                      clear
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}

      <details className="sale-more mt-4">
        <summary>license text</summary>
        <pre className="t-small mt-4 font-sans break-words whitespace-pre-wrap text-mute">{it.license_terms}</pre>
      </details>
      {sale.status === 'paid' && it.license_type === 'exclusive' && (
        <div className="mt-3">
          <Note>exclusive: take it down from beatstars.</Note>
        </div>
      )}
    </Block>
  )
}

/* ---- license templates ---- */

function Licenses({ fail }: { fail: Fail }) {
  const [list, setList] = useState<LicenseTemplate[] | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    salesApi
      .licenses()
      .then((r) => setList(r.templates))
      .catch((e) => fail(e, setErr))
  }, [fail])
  if (!list) return err ? <Problem>{err}</Problem> : <p className="text-mute lowercase">loading…</p>
  return (
    <div className="grid gap-12">
      <Note>placeholders: {'{{customer}} {{beat}} {{date}} {{amount}} {{order}}'}. past sales keep their copy.</Note>
      {list.map((t) => (
        <LicenseEditor key={t.type} t={t} fail={fail} saved={setList} />
      ))}
    </div>
  )
}

function LicenseEditor({ t, fail, saved }: { t: LicenseTemplate; fail: Fail; saved: (l: LicenseTemplate[]) => void }) {
  const [name, setName] = useState(t.name)
  const [body, setBody] = useState(t.body)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const dirty = name !== t.name || body !== t.body
  return (
    <Block
      label={t.type}
      aside={
        <span className="t-small text-dim">
          {/* the template version is internal (it still goes up on each save); show only default / last edited */}
          {t.builtIn ? 'default' : when(t.updated_at) || 'edited'}
        </span>
      }
    >
      <div className="grid gap-5">
        <Field label="name" value={name} onChange={setName} />
        <Field label="text" textarea rows={12} value={body} onChange={setBody} />
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="btn-line admin-mini"
            disabled={!dirty || busy}
            onClick={async () => {
              setBusy(true)
              setMsg('')
              try {
                const r = await salesApi.saveLicense(t.type, name, body)
                saved(r.templates)
                setMsg('saved.')
              } catch (e) {
                fail(e, setMsg)
              } finally {
                setBusy(false)
              }
            }}
          >
            {busy ? 'saving…' : 'save'}
          </button>
          {msg && <span className="t-small text-mute lowercase">{msg}</span>}
        </div>
      </div>
    </Block>
  )
}
