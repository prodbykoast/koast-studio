import { useEffect, useState } from 'react'
import type { SectionKey } from '../content/defaults.ts'
import { ApiError, salesApi, type SaleList } from './api.ts'
import { ABOUT_TAB, type Tab } from './nav.tsx'
import { openSalesFilter } from './Sales.tsx'

// admin > overview: the landing screen. What needs the admin right now (each line goes straight there), the
// site's pages with their state, and the latest sales. Reads only: it changes nothing.

const STATUS: Record<string, string> = { draft: 'draft', awaiting_payment: 'awaiting payment', paid: 'paid', cancelled: 'cancelled', refunded: 'refunded', disputed: 'disputed' }
// in the nav's order (the site's order)
const SITE_PAGES: SectionKey[] = ['home', 'beats', 'sounds', 'music', 'about', 'contact']
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const today = () => new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date()).toLowerCase()
const day = (iso: string) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(d).toLowerCase()
}

type Todo = { key: string; text: string; action: string; run: () => void }

export default function Overview({
  hidden,
  go,
  dirty,
  customized,
  unread,
  media,
  onExpired,
}: {
  hidden: boolean
  go: (t: Tab) => void
  dirty: SectionKey[]
  customized: SectionKey[]
  unread: number
  media: boolean
  onExpired: () => void
}) {
  const [sales, setSales] = useState<SaleList | null>(null)
  const [salesErr, setSalesErr] = useState('')

  // fresh numbers every time the overview is opened
  useEffect(() => {
    if (hidden) return
    let live = true
    salesApi
      .list('', 'all')
      .then((d) => live && (setSales(d), setSalesErr('')))
      .catch((e) => {
        if (!live) return
        if (e instanceof ApiError && e.status === 401) return onExpired()
        setSalesErr(e instanceof Error ? e.message : 'couldn’t load sales')
      })
    return () => {
      live = false
    }
  }, [hidden, onExpired])

  const todos: Todo[] = []
  if (unread) todos.push({ key: 'unread', text: `${plural(unread, 'unread message')} from the contact form`, action: 'read', run: () => go('messages') })
  for (const k of dirty) todos.push({ key: `dirty-${k}`, text: `${k} has unsaved changes`, action: 'review & save', run: () => go(k) })
  if (sales) {
    const { draft, awaiting } = sales.counts
    if (awaiting) todos.push({ key: 'awaiting', text: `${plural(awaiting, 'sale')} waiting on payment`, action: 'see', run: () => openSalesFilter('awaiting') })
    if (draft) todos.push({ key: 'draft', text: `${plural(draft, 'draft sale')} not sent yet`, action: 'finish', run: () => openSalesFilter('draft') })
    const c = sales.config
    const missing = [!c.bucket && 'file storage', !c.links && 'download links', !c.email && 'email', !c.stripe && 'stripe', c.stripe && !c.webhook && 'stripe webhook'].filter(Boolean)
    if (missing.length) todos.push({ key: 'setup', text: `sales not fully set up: ${missing.join(', ')}`, action: 'details', run: () => go('sales') })
  }
  if (!media) todos.push({ key: 'media', text: 'media storage isn’t connected, so uploads will fail', action: 'settings', run: () => go('settings') })

  const recent = sales?.sales.slice(0, 5) ?? []

  return (
    <section id="admin-overview" data-tab="overview" hidden={hidden} aria-labelledby="admin-overview-h" className="admin-section">
      <div className="admin-head">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <div>
            <p className="t-label">{today()}</p>
            <h2 id="admin-overview-h" className="t-headline mt-3" tabIndex={-1}>
              overview.
            </h2>
          </div>
          <div className="flex flex-wrap gap-2">
            <a href="#sales/new" className="btn-solid admin-mini" data-overview-action="new-sale">
              new sale
            </a>
          </div>
        </div>
      </div>

      <div className="admin-overview">
        <div className="admin-panel" data-overview="todo">
          <h3 className="t-label">needs you</h3>
          {todos.length === 0 ? (
            <p className="admin-allclear" role="status">
              {sales || salesErr ? 'all clear. nothing needs you right now.' : 'checking…'}
            </p>
          ) : (
            <ul className="admin-rows">
              {todos.map((t) => (
                <li key={t.key}>
                  <button type="button" className="admin-row" onClick={t.run}>
                    <span className="flex min-w-0 items-center gap-3">
                      <span aria-hidden="true" className="admin-dot" />
                      <span className="min-w-0 text-bone">{t.text}</span>
                    </span>
                    <span className="admin-row-go">{t.action} →</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="admin-panel" data-overview="sales">
          <div className="flex items-baseline justify-between gap-4">
            <h3 className="t-label">latest sales</h3>
            <a href="#sales" className="admin-inline-link t-small">
              all sales →
            </a>
          </div>
          {salesErr && <p className="t-small mt-4 text-mute">couldn’t load sales: {salesErr}</p>}
          {!sales && !salesErr && (
            <p className="t-small mt-4 text-dim lowercase" role="status">
              loading…
            </p>
          )}
          {sales && recent.length === 0 && (
            <p className="mt-4 text-mute lowercase">
              no sales yet.{' '}
              <a href="#sales/new" className="admin-inline-link">
                make the first one →
              </a>
            </p>
          )}
          {recent.length > 0 && (
            <ul className="admin-rows">
              {recent.map((s) => (
                <li key={s.id}>
                  <a href={`#sales/${encodeURIComponent(s.id)}`} className="admin-row" aria-label={`open ${s.order}, ${s.customer_name}`}>
                    <span className="min-w-0">
                      <span className="block truncate text-bone">{s.customer_name}</span>
                      <span className="t-small block truncate text-dim">
                        {s.order} · {s.beat_title}
                        {s.beats > 1 ? ` + ${s.beats - 1} more` : ''}
                      </span>
                    </span>
                    <span className="admin-status" data-status={s.access === 'revoked' ? 'revoked' : s.status}>
                      {s.access === 'revoked' ? 'revoked' : (STATUS[s.status] ?? s.status)}
                      <span className="text-dim"> · {day(s.created_at)}</span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          )}
          {sales && (
            <dl className="admin-stats">
              {(
                [
                  ['drafts', 'draft'],
                  ['awaiting', 'awaiting'],
                  ['paid', 'paid'],
                ] as const
              ).map(([label, f]) => (
                <div key={f}>
                  <dt className="t-small text-dim">{label}</dt>
                  <dd>
                    <button type="button" className="admin-stat" onClick={() => openSalesFilter(f)} aria-label={`${sales.counts[f]} ${label}: show them`}>
                      {sales.counts[f]}
                    </button>
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>

        <div className="admin-panel admin-panel-wide" data-overview="pages">
          <h3 className="t-label">site pages</h3>
          <ul className="admin-rows">
            {SITE_PAGES.map((k) => {
              const state = dirty.includes(k) ? 'unsaved changes' : customized.includes(k) ? 'customized' : 'built-in defaults'
              const page = ABOUT_TAB[k].page
              return (
                <li key={k} className="admin-page-row">
                  <button type="button" className="admin-row" onClick={() => go(k)} aria-label={`edit ${k}: ${state}`}>
                    <span className="min-w-0">
                      <span className="block text-bone">{k}</span>
                      <span className="t-small block text-dim">{ABOUT_TAB[k].blurb}</span>
                    </span>
                    <span className="admin-status" data-status={dirty.includes(k) ? 'unsaved' : customized.includes(k) ? 'custom' : 'default'}>
                      {state}
                    </span>
                  </button>
                  {page && (
                    <a href={page} target="_blank" rel="noopener noreferrer" className="admin-row-view" aria-label={`view ${k} on the site (opens in a new tab)`}>
                      view ↗
                    </a>
                  )}
                </li>
              )
            })}
          </ul>
          <p className="t-small mt-4 text-dim lowercase">
            site-wide bits (favicon, footer socials, tracking) live in{' '}
            <a
              href="#settings"
              className="admin-inline-link"
              onClick={(e) => {
                e.preventDefault()
                go('settings')
              }}
            >
              settings
            </a>
            .
          </p>
        </div>
      </div>
    </section>
  )
}
