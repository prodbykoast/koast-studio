import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { appleMusicEmbed, DEFAULTS, SECTION_KEYS, youtubeId, type SectionKey, type SiteContent } from '../content/defaults.ts'
import { mergeContent } from '../content/merge.ts'
import { seconds } from '../components/LoopCover.tsx'
import { useCatalog } from '../beats/useCatalog.ts'
import { usePageTitle } from '../usePageTitle.ts'
import { api, ApiError, type Message } from './api.ts'
import { Card, Check, Field, Group, Hint, isHttp, ItemControls, labelClass, move, Pair, Problem, Select, Upload } from './ui.tsx'
import { ID_FORMAT } from '../analytics.ts'
import Sales, { leaveSale } from './Sales.tsx'
import { ABOUT_TAB, Crumbs, type Tab } from './nav.tsx'
import Overview from './Overview.tsx'

type Status = 'checking' | 'locked' | 'open' | 'unavailable'

export default function Admin() {
  usePageTitle('admin')
  const [status, setStatus] = useState<Status>('checking')
  const [message, setMessage] = useState('')
  const [info, setInfo] = useState<{ db: boolean; media: boolean }>({ db: true, media: true })

  // keep the admin out of search results
  useEffect(() => {
    const meta = document.createElement('meta')
    meta.name = 'robots'
    meta.content = 'noindex, nofollow'
    document.head.appendChild(meta)
    return () => meta.remove()
  }, [])

  useEffect(() => {
    api
      .session()
      .then((s) => {
        setInfo({ db: s.db, media: s.media })
        setStatus('open')
      })
      .catch((e: ApiError) => {
        if (e.status === 401) setStatus('locked')
        else {
          setMessage(e.message)
          setStatus('unavailable')
        }
      })
  }, [])

  const onExpired = useCallback(() => setStatus('locked'), [])
  // how many content sections have unsaved edits (reported by the editor): logging out asks first
  const [unsaved, setUnsaved] = useState(0)

  const logout = async () => {
    if (!leaveSale()) return
    if (unsaved && !window.confirm(`log out? ${unsaved === 1 ? 'one section has' : `${unsaved} sections have`} unsaved changes; they'll be lost.`)) return
    await api.logout().catch(() => {})
    setStatus('locked')
  }

  return (
    <main className="gutter admin selectable mx-auto min-h-dvh max-w-[76rem] pt-[calc(env(safe-area-inset-top)+clamp(24px,1rem+2vw,56px))]">
      <header className="admin-top">
        <h1 className="admin-brand">
          {status === 'open' ? (
            <a href="#overview" className="admin-brand-link" aria-label="koast.studio admin: overview">
              <span className="t-label">koast.studio</span>
              <span className="admin-brand-name">admin.</span>
            </a>
          ) : (
            <>
              <span className="t-label">koast.studio</span>
              <span className="admin-brand-name">admin.</span>
            </>
          )}
        </h1>
        {status === 'open' && (
          <div className="flex flex-wrap gap-2">
            <a href="/" target="_blank" rel="noopener noreferrer" className="btn-line admin-mini">
              view site ↗<span className="sr-only"> (opens in a new tab)</span>
            </a>
            <button type="button" onClick={logout} className="btn-line admin-mini">
              log out
            </button>
          </div>
        )}
      </header>

      <div className="mt-[clamp(16px,0.5rem+1.5vw,32px)]">
        {status === 'checking' && (
          <p className="text-mute lowercase" role="status">
            loading…
          </p>
        )}
        {status === 'unavailable' && <Problem>{message}</Problem>}
        {status === 'locked' && <Gate onOpen={() => window.location.reload()} />}
        {status === 'open' && <Editor info={info} onExpired={onExpired} onUnsaved={setUnsaved} />}
      </div>
    </main>
  )
}

function Gate({ onOpen }: { onOpen: () => void }) {
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!password || busy) return
    setBusy(true)
    setErr('')
    try {
      await api.login(password)
      onOpen()
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'login failed')
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="grid max-w-sm gap-6">
      <div>
        <label htmlFor="admin-password" className={labelClass}>
          password
        </label>
        <input
          id="admin-password"
          type="password"
          autoComplete="current-password"
          autoFocus
          value={password}
          aria-invalid={err ? true : undefined}
          onChange={(e) => setPassword(e.target.value)}
          className="field"
        />
        {err && <Problem>{err}</Problem>}
      </div>
      <button type="submit" className="btn-solid w-full" disabled={busy || !password}>
        {busy ? 'checking…' : 'log in'}
      </button>
      <p className="t-small -mt-2 text-dim lowercase">the admin password set for this site. too many wrong tries locks it for a while.</p>
    </form>
  )
}

type SaveState = { state: 'idle' | 'saving' | 'saved' | 'error'; msg?: string }
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

const TITLES: Record<SectionKey, string> = { home: 'home', beats: 'beats', music: 'music', sounds: 'sounds', about: 'about', contact: 'contact', settings: 'settings' }
const isSectionTab = (t: Tab): t is SectionKey => t !== 'overview' && t !== 'messages' && t !== 'sales'
/** The nav, in groups: the overview first, then the site's pages in site order, then the business side, then setup. */
const GROUPS: { label: string; tabs: Tab[] }[] = [
  { label: '', tabs: ['overview'] },
  { label: 'site pages', tabs: ['home', 'beats', 'sounds', 'music', 'about', 'contact'] },
  { label: 'business', tabs: ['messages', 'sales'] },
  { label: 'setup', tabs: ['settings'] },
]
const TABS: Tab[] = GROUPS.flatMap((g) => g.tabs)
const groupOf = (t: Tab) => GROUPS.find((g) => g.tabs.includes(t))?.label ?? ''
const isTab = (v: string): v is Tab => (TABS as string[]).includes(v)
/** The tab from the url: "#music" -> music, "#sales/new" -> sales (the rest is the sales screen's own); none -> overview. */
const tabFromHash = (): Tab => {
  const h = window.location.hash.replace(/^#/, '').split('/')[0]
  return isTab(h) ? h : 'overview'
}
const tabLabel = (t: Tab) => (isSectionTab(t) ? TITLES[t] : t)
const clock = () => new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' }).format(new Date()).toLowerCase()

function Editor({ info, onExpired, onUnsaved }: { info: { db: boolean; media: boolean }; onExpired: () => void; onUnsaved: (n: number) => void }) {
  const [stored, setStored] = useState<Record<string, unknown> | null>(null)
  const [draft, setDraft] = useState<SiteContent>(DEFAULTS)
  const [saves, setSaves] = useState<Partial<Record<SectionKey, SaveState>>>({})
  const [loadErr, setLoadErr] = useState('')
  const [unread, setUnread] = useState(0)
  const [active, setActive] = useState<Tab>(tabFromHash)
  const shell = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!info.db) return
    api
      .content()
      .then((c) => {
        setStored(c)
        setDraft(mergeContent(c))
      })
      .catch((e: ApiError) => (e.status === 401 ? onExpired() : setLoadErr(e.message)))
  }, [info.db, onExpired])

  // the tab lives in the url (#music), so back / forward and reloads land on the same section
  // leaving sales with an open sale's edits unsaved asks first (back / forward included)
  const activeRef = useRef(active)
  activeRef.current = active
  const lastHash = useRef(window.location.hash)
  useEffect(() => {
    const on = () => {
      const t = tabFromHash()
      if (activeRef.current === 'sales' && t !== 'sales' && !leaveSale()) return window.location.replace(lastHash.current || '#sales')
      lastHash.current = window.location.hash
      setActive(t)
    }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  const go = useCallback((t: Tab) => {
    if (activeRef.current === 'sales' && t !== 'sales' && !leaveSale()) return
    lastHash.current = `#${t}`
    if (window.location.hash !== `#${t}`) window.location.hash = t
    setActive(t)
  }, [])
  // switching tabs: back to the top of the section (only if scrolled past it), keep the tab in view
  useEffect(() => {
    const top = (shell.current?.getBoundingClientRect().top ?? 0) + window.scrollY
    if (window.scrollY > top) window.scrollTo({ top: Math.max(0, top - 8) })
    document.querySelector(`[data-tab-link="${active}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [active])

  // what the live site shows right now, per section: the baseline for "unsaved changes"
  const live = useMemo(() => mergeContent(stored ?? {}), [stored])
  const dirty = useMemo(() => SECTION_KEYS.filter((k) => !same(draft[k], live[k])), [draft, live])
  useEffect(() => onUnsaved(dirty.length), [dirty.length, onUnsaved])

  // leaving with unsaved edits asks first
  useEffect(() => {
    if (!dirty.length) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty.length])

  const set = <K extends SectionKey>(key: K) => (value: SiteContent[K]) => {
    setDraft((d) => ({ ...d, [key]: value }))
    setSaves((s) => ({ ...s, [key]: { state: 'idle' } }))
  }

  const save = async (key: SectionKey, reset = false) => {
    if (reset && !window.confirm(`reset ${key} to the built-in defaults? this removes your saved changes for this section.`)) return
    setSaves((s) => ({ ...s, [key]: { state: 'saving' } }))
    try {
      await api.save(key, reset ? null : draft[key])
      setStored((c) => {
        const next = { ...(c ?? {}) }
        if (reset) delete next[key]
        else next[key] = draft[key]
        return next
      })
      if (reset) setDraft((d) => ({ ...d, [key]: DEFAULTS[key] }))
      setSaves((s) => ({ ...s, [key]: { state: 'saved', msg: `${reset ? 'reset to defaults' : 'saved'} ${clock()}. live now.` } }))
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return onExpired()
      setSaves((s) => ({ ...s, [key]: { state: 'error', msg: e instanceof Error ? e.message : 'save failed' } }))
    }
  }

  const discard = (key: SectionKey) => {
    setDraft((d) => ({ ...d, [key]: live[key] }))
    setSaves((s) => ({ ...s, [key]: { state: 'idle' } }))
  }

  // ctrl / cmd + s saves the open section
  const saveRef = useRef<() => void>(() => {})
  saveRef.current = () => {
    if (isSectionTab(active) && dirty.includes(active) && saves[active]?.state !== 'saving') save(active)
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        saveRef.current()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (!info.db) return <Problem>database not connected (DB binding missing). see docs/admin-setup.md.</Problem>
  if (loadErr) return <Problem>{loadErr}</Problem>
  if (!stored)
    return (
      <p className="text-mute lowercase" role="status">
        loading content…
      </p>
    )

  const props = (key: SectionKey) => ({
    id: key,
    title: TITLES[key],
    hidden: active !== key,
    customized: key in stored,
    dirty: dirty.includes(key),
    save: saves[key] ?? { state: 'idle' as const },
    onSave: () => save(key),
    onReset: () => save(key, true),
    onDiscard: () => discard(key),
  })

  return (
    <div ref={shell} className="admin-shell">
      <aside className="admin-side">
        <Search onJump={go} />
        <nav aria-label="admin sections" className="admin-nav">
          <ul>
            {GROUPS.map((g) => (
              <li key={g.label || 'top'} className="admin-group">
                {g.label && (
                  <span className="admin-group-label" aria-hidden="true">
                    {g.label}
                  </span>
                )}
                <ul aria-label={g.label || undefined}>
                  {g.tabs.map((t) => (
                    <li key={t}>
                      <a href={`#${t}`} data-tab-link={t} aria-current={active === t ? 'page' : undefined} className="admin-tab" onClick={(e) => (e.preventDefault(), go(t))}>
                        {tabLabel(t)}
                        {isSectionTab(t) && dirty.includes(t) && (
                          <>
                            <span aria-hidden="true" className="admin-dot" />
                            <span className="sr-only">(unsaved changes)</span>
                          </>
                        )}
                        {t === 'messages' && unread > 0 && (
                          <span className="cart-count tabular-nums">
                            <span aria-hidden="true">{unread}</span>
                            <span className="sr-only">({unread} unread)</span>
                          </span>
                        )}
                      </a>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </nav>
      </aside>

      <div id="admin-sections" className="min-w-0">
        {!info.media && <Problem>media storage not connected (MEDIA_BUCKET binding missing). uploads will fail.</Problem>}
        <Overview hidden={active !== 'overview'} go={go} dirty={dirty} customized={SECTION_KEYS.filter((k) => k in stored)} unread={unread} media={info.media} onExpired={onExpired} />
        <Section {...props('home')}>
          <HomeEditor value={draft.home} onChange={set('home')} />
        </Section>
        <Section {...props('beats')}>
          <BeatsEditor value={draft.beats} onChange={set('beats')} />
        </Section>
        <Section {...props('sounds')}>
          <SoundsEditor value={draft.sounds} onChange={set('sounds')} />
        </Section>
        <Section {...props('music')}>
          <MusicEditor value={draft.music} onChange={set('music')} />
        </Section>
        <Section {...props('about')}>
          <AboutEditor value={draft.about} onChange={set('about')} />
        </Section>
        <Section {...props('contact')}>
          <ContactEditor value={draft.contact} onChange={set('contact')} />
        </Section>
        <Messages hidden={active !== 'messages'} onExpired={onExpired} onUnread={setUnread} />
        <Sales hidden={active !== 'sales'} onExpired={onExpired} />
        <Section {...props('settings')}>
          <SettingsEditor value={draft.settings} onChange={set('settings')} />
        </Section>
      </div>
    </div>
  )
}

/* ---- search: every label, group and item title across all sections; picking one opens its tab,
   scrolls to it and focuses its field ---- */

type Hit = { tab: Tab; text: string; where: string; el: Element }

function Search({ onJump }: { onJump: (t: Tab) => void }) {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<Hit[]>([])
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const term = q.trim().toLowerCase()
    if (term.length < 2) return setHits([])
    const out: Hit[] = []
    const seen = new Set<string>()
    for (const sec of document.querySelectorAll<HTMLElement>('#admin-sections [data-tab]')) {
      const tab = sec.dataset.tab as Tab
      if (tab === 'overview') continue
      for (const el of sec.querySelectorAll('h2, h3, label, [data-find]')) {
        const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim().replace(/\.$/, '')
        if (!text || !text.toLowerCase().includes(term)) continue
        const card = el.closest('[data-card]')?.querySelector('[data-find-title]')?.textContent?.trim()
        const group = el.closest('[data-group]')?.querySelector('h3')?.textContent?.trim()
        const ctx = card && card !== text ? card : group && group !== text ? group : ''
        const where = [tab, ctx].filter(Boolean).join(' · ')
        const key = `${where}|${text}`
        if (seen.has(key)) continue
        seen.add(key)
        out.push({ tab, text, where, el })
      }
    }
    setHits(out.slice(0, 8))
  }, [q])

  // "/" jumps to search from anywhere that isn't a text field
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !t.closest('input, textarea, select, [contenteditable]')) {
        e.preventDefault()
        input.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const pick = (h: Hit) => {
    onJump(h.tab)
    setQ('')
    // after the tab is shown: bring the field into view, focus it, mark it for a moment
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const target = h.el.closest('[data-card]') && h.el.matches('[data-find-title]') ? h.el.closest('[data-card]')! : h.el
        target.scrollIntoView({ block: 'center' })
        const forId = h.el instanceof HTMLLabelElement ? h.el.htmlFor : ''
        const control = (forId && document.getElementById(forId)) || target.parentElement?.querySelector<HTMLElement>('input, textarea, select')
        control?.focus({ preventScroll: true })
        const mark = h.el instanceof HTMLLabelElement || h.el.matches('[data-find]:not([data-find-title])') ? h.el.parentElement! : target
        mark.setAttribute('data-found', '')
        window.setTimeout(() => mark.removeAttribute('data-found'), 1600)
      }),
    )
  }

  return (
    <div className="admin-search" role="search">
      <label htmlFor="admin-search" className="sr-only">
        search the admin
      </label>
      <input
        ref={input}
        id="admin-search"
        type="search"
        value={q}
        placeholder="search  /"
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && hits[0]) (e.preventDefault(), pick(hits[0]))
          if (e.key === 'Escape') setQ('')
        }}
        className="field mt-0"
      />
      {q.trim().length >= 2 && (
        <ul className="admin-hits" aria-label="search results">
          {hits.length ? (
            hits.map((h, i) => (
              <li key={i}>
                <button type="button" className="admin-hit" onClick={() => pick(h)}>
                  <span className="truncate text-bone">{h.text.toLowerCase()}</span>
                  <span className="t-small truncate text-dim">{h.where}</span>
                </button>
              </li>
            ))
          ) : (
            <li className="t-small px-3 py-2 text-dim lowercase">nothing matches.</li>
          )}
        </ul>
      )}
    </div>
  )
}

/* ---- messages: contact form submissions (not a content section: no save/reset) ---- */

const when = (iso: string) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(d).toLowerCase()
}

function Messages({ hidden, onExpired, onUnread }: { hidden: boolean; onExpired: () => void; onUnread: (n: number) => void }) {
  const [list, setList] = useState<Message[] | null>(null)
  const [emailOn, setEmailOn] = useState(true)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState<number | null>(null)

  const fail = useCallback(
    (e: unknown) => {
      if (e instanceof ApiError && e.status === 401) return onExpired()
      setErr(e instanceof Error ? e.message : 'request failed')
    },
    [onExpired],
  )
  const load = useCallback(() => {
    setErr('')
    api
      .messages()
      .then((r) => {
        setList(r.messages)
        setEmailOn(r.email)
      })
      .catch(fail)
  }, [fail])
  useEffect(load, [load])
  useEffect(() => onUnread(list?.filter((m) => !m.read).length ?? 0), [list, onUnread])

  const setRead = async (m: Message, read: boolean) => {
    setBusy(m.id)
    try {
      await api.markRead(m.id, read)
      setList((l) => l?.map((x) => (x.id === m.id ? { ...x, read: read ? 1 : 0 } : x)) ?? l)
    } catch (e) {
      fail(e)
    } finally {
      setBusy(null)
    }
  }
  const remove = async (m: Message) => {
    if (!window.confirm(`delete the message from ${m.name}? this can't be undone.`)) return
    setBusy(m.id)
    try {
      await api.deleteMessage(m.id)
      setList((l) => l?.filter((x) => x.id !== m.id) ?? l)
    } catch (e) {
      fail(e)
    } finally {
      setBusy(null)
    }
  }

  const unread = list?.filter((m) => !m.read).length ?? 0
  return (
    <section id="admin-messages" data-tab="messages" hidden={hidden} aria-labelledby="admin-messages-h" className="admin-section">
      <SectionHead id="messages" title="messages" state={list ? `${list.length} total · ${unread} unread` : ''} />
      {!emailOn && <Hint>email delivery is off (RESEND_API_KEY not set). messages are saved here only.</Hint>}
      {err && <Problem>{err}</Problem>}
      {!list && !err && <p className="text-mute lowercase">loading messages…</p>}
      {list && list.length === 0 && <p className="mt-4 text-mute lowercase">no messages yet.</p>}
      {list && list.length > 0 && (
        <ul className="mt-6 border-t border-line" aria-label="messages">
          {list.map((m) => (
            <li key={m.id} className="border-b border-line py-5" data-unread={!m.read || undefined}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <p className="font-bold text-bone">
                  {!m.read && <span aria-hidden="true" className="mr-2 inline-block size-2 rounded-full bg-bone align-middle" />}
                  {m.name}
                  {!m.read && <span className="sr-only"> (unread)</span>}
                </p>
                <p className="t-small text-dim tabular-nums">{when(m.created_at)}</p>
              </div>
              <p className="t-small break-all text-mute select-all">{m.email}</p>
              <p className="mt-3 break-words whitespace-pre-wrap text-bone">{m.message}</p>
              {emailOn && !m.emailed && <p className="t-small mt-2 text-dim">not emailed{m.email_error ? `: ${m.email_error}` : ''}</p>}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-2">
                  {/^[^\s@?&#%]+@[^\s@?&#%]+$/.test(m.email) && (
                    <a href={`mailto:${m.email}`} className="btn-solid admin-mini" aria-label={`reply to ${m.name} by email`}>
                      reply
                    </a>
                  )}
                  <button type="button" className="btn-line admin-mini" disabled={busy === m.id} onClick={() => setRead(m, !m.read)} aria-label={`mark message from ${m.name} ${m.read ? 'unread' : 'read'}`}>
                    {busy === m.id ? 'saving…' : m.read ? 'mark unread' : 'mark read'}
                  </button>
                </div>
                {/* destructive: apart from the rest, and it asks first */}
                <button type="button" className="sale-x" disabled={busy === m.id} onClick={() => remove(m)} aria-label={`delete message from ${m.name}`}>
                  delete…
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="btn-line admin-mini mt-6" onClick={load} disabled={!list && !err}>
        {!list && !err ? 'loading…' : 'refresh'}
      </button>
    </section>
  )
}

/** The trail for a top-level tab: overview / group / tab. */
const trailFor = (t: Tab) => [{ label: 'overview', href: '#overview' }, ...(groupOf(t) ? [{ label: groupOf(t) }] : []), { label: tabLabel(t) }]

function SectionHead({ id, title, state }: { id: Tab; title: string; state: string }) {
  const about = ABOUT_TAB[id]
  return (
    <div className="admin-head">
      <Crumbs trail={trailFor(id)} />
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <h2 id={`admin-${id}-h`} className="t-headline" tabIndex={-1}>
          {title}.
        </h2>
        {state && <span className="t-label">{state}</span>}
      </div>
      <p className="admin-blurb">
        {about.blurb}
        {about.page && (
          <>
            {' '}
            <a href={about.page} target="_blank" rel="noopener noreferrer" className="admin-inline-link">
              view {about.page === '/' ? 'the home page' : about.page} ↗<span className="sr-only"> (opens in a new tab)</span>
            </a>
          </>
        )}
      </p>
    </div>
  )
}

function Section({
  id,
  title,
  hidden,
  customized,
  dirty,
  save,
  onSave,
  onReset,
  onDiscard,
  children,
}: {
  id: SectionKey
  title: string
  hidden: boolean
  customized: boolean
  dirty: boolean
  save: SaveState
  onSave: () => void
  onReset: () => void
  onDiscard: () => void
  children: ReactNode
}) {
  const busy = save.state === 'saving'
  const state = customized ? 'customized' : 'using defaults' // what's live; unsaved edits: the save bar
  // the save bar's line: what's going on with this section right now, in plain words
  const line =
    save.state === 'saving'
      ? 'saving…'
      : save.state === 'error'
        ? `couldn't save: ${save.msg}`
        : dirty
          ? 'unsaved changes'
          : save.state === 'saved'
            ? (save.msg ?? 'saved. live now.')
            : customized
              ? 'all saved. live now.'
              : 'using the built-in defaults.'
  const tone = save.state === 'error' || dirty ? 'loud' : save.state === 'saved' ? 'done' : 'quiet'
  return (
    <section id={`admin-${id}`} data-tab={id} hidden={hidden} aria-labelledby={`admin-${id}-h`} className="admin-section">
      <SectionHead id={id} title={title} state={state} />
      <div className="grid gap-8">{children}</div>
      {customized && (
        <div className="mt-12 border-t border-line pt-6">
          <button type="button" className="btn-line admin-mini" onClick={onReset} disabled={busy}>
            reset {title} to defaults
          </button>
        </div>
      )}
      <div className="admin-savebar" data-tone={tone}>
        <p role="status" aria-live="polite" className="admin-saveline">
          <span aria-hidden="true" className="admin-dot" />
          <span className="min-w-0">{line}</span>
        </p>
        <div className="flex shrink-0 gap-2">
          {dirty && (
            <button type="button" className="btn-line admin-mini" onClick={onDiscard} disabled={busy}>
              undo
            </button>
          )}
          <button type="button" className="btn-solid admin-save" onClick={onSave} disabled={busy || !dirty}>
            {busy ? 'saving…' : `save ${title}`}
          </button>
        </div>
      </div>
    </section>
  )
}

// ---- section editors ----

function HomeEditor({ value, onChange }: { value: SiteContent['home']; onChange: (v: SiteContent['home']) => void }) {
  const customVideo = value.video !== DEFAULTS.home.video
  return (
    <>
      <div className="grid gap-3">
        <Upload label="background video" kind="video" value={value.video} onChange={(video) => onChange({ ...value, video })} />
        {customVideo && (
          <button type="button" className="btn-line justify-self-start" onClick={() => onChange({ ...value, video: DEFAULTS.home.video })}>
            use original video
          </button>
        )}
      </div>
      <div className="grid gap-3">
        <Upload
          label="poster image"
          kind="image"
          value={value.poster}
          onChange={(poster) => onChange({ ...value, poster })}
          hint={`the still that covers the hero until the video starts, and stays if a phone blocks autoplay (low power mode). use a frame from the video. empty: the built-in still for the original video${customVideo ? ', black for this one' : ''}.`}
        />
        {value.poster && (
          <button type="button" className="btn-line justify-self-start" onClick={() => onChange({ ...value, poster: '' })}>
            use automatic poster
          </button>
        )}
        {customVideo && !value.poster && <Hint>tip: your uploaded video has no poster yet, so a phone in low power mode sees a black hero.</Hint>}
      </div>
      <Field label="enter button label" value={value.enterLabel} placeholder="enter" onChange={(enterLabel) => onChange({ ...value, enterLabel })} />
    </>
  )
}

function BeatsEditor({ value, onChange }: { value: SiteContent['beats']; onChange: (v: SiteContent['beats']) => void }) {
  const setTier = (i: number, patch: Partial<SiteContent['beats']['tiers'][number]>) =>
    onChange({ ...value, tiers: value.tiers.map((t, j) => (j === i ? { ...t, ...patch } : t)) })
  return (
    <>
      <Pair>
        <Field
          label="beatstars store id"
          value={value.storeId}
          inputMode="decimal"
          onChange={(storeId) => onChange({ ...value, storeId: storeId.trim() })}
          hint="used for the view full store link. the beat list itself always loads live from beatstars."
        />
        <Field label="bulk deals line" value={value.bulkDeals} onChange={(bulkDeals) => onChange({ ...value, bulkDeals })} hint="shown next to the licenses heading. empty = hidden." />
      </Pair>
      <Group title="licenses" hint="each opens on tap. features: one per line.">
        {value.tiers.map((t, i) => (
          <Card key={i} n={i + 1} title={t.name}>
            <Field label="name" value={t.name} onChange={(name) => setTier(i, { name })} />
            <Field label="description" textarea rows={3} value={t.description} onChange={(description) => setTier(i, { description })} />
            <Field
              label="features (one per line)"
              textarea
              rows={Math.max(4, t.features.length + 1)}
              value={t.features.join('\n')}
              onChange={(f) => setTier(i, { features: f.split('\n') })}
            />
          </Card>
        ))}
      </Group>
      <LoopFixes value={value.loopFixes} onChange={(loopFixes) => onChange({ ...value, loopFixes })} />
    </>
  )
}

const SHIFTS = Array.from({ length: 17 }, (_, i) => i - 8).map((n) => ({
  value: String(n),
  label: n === 0 ? 'no change' : `${n < 0 ? 'earlier' : 'later'} by ${Math.abs(n) / 2} beat${Math.abs(n) === 2 ? '' : 's'}`,
}))

/** Per-beat downbeat fixes for beats whose loop doesn't start on the one. */
function LoopFixes({ value, onChange }: { value: SiteContent['beats']['loopFixes']; onChange: (v: SiteContent['beats']['loopFixes']) => void }) {
  const cat = useCatalog()
  const name = (t: string) => t.split('|')[0].trim() || t
  const beats = cat.status === 'ready' ? cat.catalog.beats.map((b) => ({ id: b.id, title: name(b.title) })).sort((a, b) => a.title.localeCompare(b.title)) : []
  const titleOf = (id: string) => beats.find((b) => b.id === id)?.title ?? id
  const setItem = (i: number, patch: Partial<SiteContent['beats']['loopFixes'][number]>) => onChange(value.map((f, j) => (j === i ? { ...f, ...patch } : f)))
  const free = beats.filter((b) => !value.some((f) => f.id === b.id))
  return (
    <Group title="loop downbeat fixes" hint="only for a beat whose loop doesn't land on the one. moves bar 1 earlier or later; the loop stays seamless.">
      {value.map((f, i) => (
        <Card
          key={f.id}
          n={i + 1}
          title={titleOf(f.id)}
          controls={<ItemControls index={i} length={value.length} onMove={(a, b) => onChange(move(value, a, b))} onRemove={() => onChange(value.filter((_, j) => j !== i))} noun="fix" />}
        >
          <Select label="move the one" value={String(f.shift)} options={SHIFTS} onChange={(v) => setItem(i, { shift: Number(v) })} />
        </Card>
      ))}
      {free.length > 0 ? (
        <Select
          label="add a beat"
          value=""
          options={[{ value: '', label: 'choose a beat…' }, ...free.map((b) => ({ value: b.id, label: b.title }))]}
          onChange={(id) => id && onChange([...value, { id, shift: 0 }])}
        />
      ) : (
        cat.status === 'loading' && <Hint>loading beats…</Hint>
      )}
    </Group>
  )
}

function MusicEditor({ value, onChange }: { value: SiteContent['music']; onChange: (v: SiteContent['music']) => void }) {
  const list = value.releases
  const setList = (releases: typeof list) => onChange({ ...value, releases })
  const setItem = (i: number, patch: Partial<(typeof list)[number]>) => setList(list.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const playlist = value.playlistUrl.trim()
  return (
    <>
      <Field label="subtitle" value={value.subtitle} placeholder="koast's selected" onChange={(subtitle) => onChange({ ...value, subtitle })} hint="the line beside the music. heading. empty = hidden." />
      <Group title="releases">
        {list.map((r, i) => (
          <Card
            key={i}
            n={i + 1}
            title={r.title}
            controls={<ItemControls noun="release" index={i} length={list.length} onMove={(a, b) => setList(move(list, a, b))} onRemove={() => setList(list.filter((_, j) => j !== i))} />}
          >
            <Pair>
              <Field label="title" value={r.title} onChange={(title) => setItem(i, { title })} />
              <Field label="artist" value={r.artist} onChange={(artist) => setItem(i, { artist })} />
            </Pair>
            <Field
              label="youtube link"
              type="url"
              value={r.url}
              placeholder="https://youtu.be/…"
              onChange={(url) => setItem(i, { url: url.trim() })}
              problem={r.url && !youtubeId(r.url) ? "that doesn't look like a youtube video link." : undefined}
            />
            <Upload label="cover image" kind="image" square value={r.cover} onChange={(cover) => setItem(i, { cover })} />
            <div className="grid gap-3">
              <Upload
                label="loop video (optional)"
                kind="video"
                value={r.loopVideo}
                onChange={(loopVideo) => setItem(i, { loopVideo })}
                hint="a short mp4 that loops muted on the square instead of the youtube clip: no youtube player, so none of its icons. listen still opens the youtube video."
              />
              {r.loopVideo && (
                <button type="button" className="btn-line admin-mini justify-self-start" onClick={() => setItem(i, { loopVideo: '' })}>
                  use the youtube clip instead
                </button>
              )}
            </div>
            <Pair>
              <Field
                label="loop start"
                value={r.loopStart}
                placeholder="auto"
                inputMode="decimal"
                onChange={(loopStart) => setItem(i, { loopStart: loopStart.trim() })}
                problem={r.loopStart && seconds(r.loopStart) === null ? 'seconds or m:ss, e.g. 1:05' : undefined}
                hint={r.loopVideo ? 'where the loop video starts. seconds or m:ss. empty = from its start.' : 'the muted loop on the square. seconds or m:ss. empty = from about a third in.'}
              />
              <Field
                label="loop end"
                value={r.loopEnd}
                placeholder="auto"
                inputMode="decimal"
                onChange={(loopEnd) => setItem(i, { loopEnd: loopEnd.trim() })}
                problem={
                  r.loopEnd && seconds(r.loopEnd) === null
                    ? 'seconds or m:ss, e.g. 1:17'
                    : seconds(r.loopEnd) !== null && seconds(r.loopStart) !== null && seconds(r.loopEnd)! <= seconds(r.loopStart)!
                      ? 'end has to be after the start.'
                      : undefined
                }
                hint={r.loopVideo ? 'empty = to the end of the loop video.' : 'empty = 12 seconds after the start.'}
              />
            </Pair>
          </Card>
        ))}
        <button type="button" className="btn-line justify-self-start" onClick={() => setList([...list, { title: '', artist: '', url: '', cover: '', loopStart: '', loopEnd: '', loopVideo: '' }])}>
          + add release
        </button>
      </Group>
      <Group title="playlist" hint="the apple music band under the releases.">
        <Field label="playlist name" value={value.playlistName} onChange={(playlistName) => onChange({ ...value, playlistName })} />
        <Field
          label="apple music playlist link"
          type="url"
          value={value.playlistUrl}
          placeholder="https://music.apple.com/us/playlist/…"
          onChange={(playlistUrl) => onChange({ ...value, playlistUrl: playlistUrl.trim() })}
          problem={playlist && !appleMusicEmbed(playlist) ? 'needs a music.apple.com link. anything else shows a plain "open in apple music" link instead of the player.' : undefined}
          hint="copy it from apple music: share, copy link."
        />
      </Group>
    </>
  )
}

const slug = (name: string) => name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
const BLANK_KIT: SiteContent['sounds']['kits'][number] = { name: '', type: 'drum kit', price: '', cover: '', href: '', description: [], contents: [], total: '' }

function SoundsEditor({ value, onChange }: { value: SiteContent['sounds']; onChange: (v: SiteContent['sounds']) => void }) {
  const kits = value.kits
  const credits = value.credits
  const setKits = (next: typeof kits) => onChange({ ...value, kits: next })
  // renaming a kit carries its songs along (credits point at kits by name)
  const setKit = (i: number, patch: Partial<(typeof kits)[number]>) => {
    const next = kits.map((k, j) => (j === i ? { ...k, ...patch } : k))
    const was = kits[i].name.trim().toLowerCase()
    const renamed = patch.name !== undefined && was && patch.name.trim().toLowerCase() !== was
    onChange({
      kits: next,
      credits: renamed ? credits.map((c) => (c.kit.trim().toLowerCase() === was ? { ...c, kit: (patch.name ?? "").trim() } : c)) : credits,
    })
  }
  const setCredits = (next: typeof credits) => onChange({ ...value, credits: next })
  const setCredit = (i: number, patch: Partial<(typeof credits)[number]>) => setCredits(credits.map((c, j) => (j === i ? { ...c, ...patch } : c)))
  const named = kits.filter((k) => slug(k.name))
  const kitOptions = [{ value: '', label: 'no kit' }, ...named.map((k) => ({ value: k.name.trim(), label: k.name.trim().toLowerCase() }))]

  return (
    <>
      <Group title="kits" hint="each kit gets its own page at /sounds/<name>. renaming a kit changes that link.">
        {named.length === 0 && <Problem>no kits with a name: the site keeps showing the built-in kits until you add one.</Problem>}
        {kits.map((k, i) => {
          const s = slug(k.name)
          const dupe = s && kits.findIndex((o) => slug(o.name) === s) !== i
          return (
            <Card
              key={i}
              n={i + 1}
              title={k.name}
              controls={<ItemControls noun="kit" index={i} length={kits.length} onMove={(a, b) => setKits(move(kits, a, b))} onRemove={() => setKits(kits.filter((_, j) => j !== i))} />}
            >
              <Pair>
                <Field
                  label="name"
                  value={k.name}
                  placeholder="WAVEWORLD"
                  onChange={(name) => setKit(i, { name })}
                  problem={dupe ? 'another kit has this name. kit pages need different names.' : undefined}
                  hint={s ? `page: /sounds/${s}` : undefined}
                />
                <Field label="type" value={k.type} placeholder="drum kit" onChange={(type) => setKit(i, { type })} />
              </Pair>
              <Pair>
                <Field label="price" value={k.price} placeholder="$49.99" onChange={(price) => setKit(i, { price })} hint='"free" for a free kit (download button), otherwise e.g. $49.99.' />
                <Field
                  label="beatstars link"
                  type="url"
                  value={k.href}
                  placeholder="https://www.beatstars.com/koast/sound-kits/…"
                  onChange={(href) => setKit(i, { href: href.trim() })}
                  problem={k.href && !isHttp(k.href) ? 'needs a full link starting with https://' : undefined}
                />
              </Pair>
              <Upload label="cover image" kind="image" square value={k.cover} onChange={(cover) => setKit(i, { cover })} hint="square." />
              <Field
                label="description (blank line between paragraphs)"
                textarea
                rows={8}
                value={k.description.join('\n\n')}
                onChange={(d) => setKit(i, { description: d.split(/\n\s*\n/) })}
              />
              <Field
                label="contents (one line each)"
                textarea
                rows={Math.max(3, k.contents.length + 1)}
                value={k.contents.join('\n')}
                onChange={(c) => setKit(i, { contents: c.split('\n') })}
              />
              <Field label="total line" value={k.total} placeholder="170+ Total Sounds - Compatible with any DAW." onChange={(total) => setKit(i, { total })} hint="the number it starts with is the sound count on the kit card." />
            </Card>
          )
        })}
        <button type="button" className="btn-line justify-self-start" onClick={() => setKits([...kits, { ...BLANK_KIT }])}>
          + add kit
        </button>
      </Group>

      <Group title="sounds heard on" hint="songs that use the kits. shown on /sounds and on the matching kit's page.">
        {credits.map((c, i) => {
          const linked = !c.kit.trim() || named.some((k) => k.name.trim().toLowerCase() === c.kit.trim().toLowerCase())
          const options = linked ? kitOptions : [...kitOptions, { value: c.kit, label: `${c.kit.toLowerCase()} (no such kit)` }]
          const current = named.find((k) => k.name.trim().toLowerCase() === c.kit.trim().toLowerCase())?.name.trim() ?? c.kit
          return (
            <Card
              key={i}
              n={i + 1}
              title={c.track}
              controls={<ItemControls noun="song" index={i} length={credits.length} onMove={(a, b) => setCredits(move(credits, a, b))} onRemove={() => setCredits(credits.filter((_, j) => j !== i))} />}
            >
              <Pair>
                <Field label="song" value={c.track} onChange={(track) => setCredit(i, { track })} />
                <Field label="artist" value={c.artist} onChange={(artist) => setCredit(i, { artist })} />
              </Pair>
              <Select label="kit used" value={current} options={options} onChange={(kit) => setCredit(i, { kit })} hint={linked ? undefined : "that kit isn't in the list above, so this song only shows on /sounds."} />
              <Field
                label="youtube link"
                type="url"
                value={c.video}
                placeholder="https://youtu.be/…  (empty = no player)"
                onChange={(video) => setCredit(i, { video: video.trim() })}
                problem={c.video && !youtubeId(c.video) ? "that doesn't look like a youtube video link." : undefined}
              />
              <Upload label="song cover" kind="image" square value={c.cover} onChange={(cover) => setCredit(i, { cover })} hint="empty or broken = the kit's cover." />
            </Card>
          )
        })}
        <button type="button" className="btn-line justify-self-start" onClick={() => setCredits([...credits, { track: '', artist: '', kit: named[0]?.name.trim() ?? '', video: '', cover: '' }])}>
          + add song
        </button>
      </Group>
    </>
  )
}

const SYNC_LABELS: { key: keyof SiteContent['about']['sync']; label: string }[] = [
  { key: 'netflix', label: 'netflix' },
  { key: 'hbomax', label: 'hbo max' },
  { key: 'nba2k', label: 'nba 2k' },
]

function AboutEditor({ value, onChange }: { value: SiteContent['about']; onChange: (v: SiteContent['about']) => void }) {
  const stats = value.stats
  const setStats = (next: typeof stats) => onChange({ ...value, stats: next })
  const genius = value.geniusUrl.trim()
  return (
    <>
      <Field
        label="bio (blank line between paragraphs)"
        textarea
        rows={14}
        value={value.bio.join('\n\n')}
        onChange={(b) => onChange({ ...value, bio: b.split(/\n\s*\n/) })}
      />
      <Group title="photo">
        <Upload label="photo" kind="image" value={value.photo.src} onChange={(src) => onChange({ ...value, photo: { ...value.photo, src } })} hint="portrait, 4:5." />
        <Pair>
          <Field label="photo description (for screen readers)" value={value.photo.alt} onChange={(alt) => onChange({ ...value, photo: { ...value.photo, alt } })} />
          <Field label="photo credit (on the photo)" value={value.photo.caption} onChange={(caption) => onChange({ ...value, photo: { ...value.photo, caption } })} />
        </Pair>
      </Group>
      <Group title="stats" hint="big number + what it means. biggest first.">
        {stats.map((s, i) => (
          <Card
            key={i}
            n={i + 1}
            title={s.big}
            controls={<ItemControls noun="stat" index={i} length={stats.length} onMove={(a, b) => setStats(move(stats, a, b))} onRemove={() => setStats(stats.filter((_, j) => j !== i))} />}
          >
            <Pair>
              <Field label="big" value={s.big} placeholder="120M+" onChange={(big) => setStats(stats.map((x, j) => (j === i ? { ...x, big } : x)))} />
              <Field label="label" value={s.label} placeholder="streams across all platforms" onChange={(label) => setStats(stats.map((x, j) => (j === i ? { ...x, label } : x)))} />
            </Pair>
          </Card>
        ))}
        {stats.length < 2 && (
          <button type="button" className="btn-line justify-self-start" onClick={() => setStats([...stats, { big: '', label: '' }])}>
            + add stat
          </button>
        )}
        {stats.length >= 2 && <Hint>two stats max: the row has room for two plus the sync logos.</Hint>}
      </Group>
      <Group title="sync featured on" hint="which logos show.">
        <div className="flex flex-wrap gap-x-8">
          {SYNC_LABELS.map((l) => (
            <Check key={l.key} label={l.label} checked={value.sync[l.key]} onChange={(on) => onChange({ ...value, sync: { ...value.sync, [l.key]: on } })} />
          ))}
        </div>
      </Group>
      <Group title="worked with" hint="the artist names on /about, in this order. empty = the built-in names.">
        <NameList value={value.workedWith} onChange={(workedWith) => onChange({ ...value, workedWith })} />
        <Field
          label='genius link ("+ many more")'
          type="url"
          value={value.geniusUrl}
          placeholder="https://genius.com/artists/Koast/songs"
          onChange={(geniusUrl) => onChange({ ...value, geniusUrl: geniusUrl.trim() })}
          problem={genius && !isHttp(genius) ? 'needs a full link starting with https://' : undefined}
          hint="empty = plain text, no link."
        />
      </Group>
    </>
  )
}

function NameList({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [added, setAdded] = useState(-1)
  return (
    <>
      <ol className="grid gap-3">
        {value.map((name, i) => (
          <li key={i} className="grid grid-cols-[2rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2 sm:grid-cols-[2rem_minmax(0,1fr)_auto]">
            <span className="t-small text-dim tabular-nums">{String(i + 1).padStart(2, '0')}</span>
            <input
              value={name}
              aria-label={`artist ${i + 1}`}
              placeholder="artist name"
              autoFocus={i === added}
              onChange={(e) => onChange(value.map((n, j) => (j === i ? e.target.value : n)))}
              className="field mt-0"
            />
            <div className="col-start-2 sm:col-start-3">
              <ItemControls noun="name" index={i} length={value.length} onMove={(a, b) => onChange(move(value, a, b))} onRemove={() => onChange(value.filter((_, j) => j !== i))} />
            </div>
          </li>
        ))}
      </ol>
      <button
        type="button"
        className="btn-line justify-self-start"
        onClick={() => {
          setAdded(value.length)
          onChange([...value, ''])
        }}
      >
        + add name
      </button>
    </>
  )
}

function ContactEditor({ value, onChange }: { value: SiteContent['contact']; onChange: (v: SiteContent['contact']) => void }) {
  return (
    <>
      <Field
        label="contact form sends to"
        type="email"
        inputMode="email"
        value={value.email}
        onChange={(email) => onChange({ ...value, email: email.trim() })}
        hint="never shown on the site or sent to visitors. messages are emailed here (when RESEND_API_KEY is set) and always saved under messages below. empty or invalid = koast's built-in management address."
      />
      <Group title="socials" hint="empty = hidden.">
        {value.socials.map((s, i) => (
          <Field
            key={s.label}
            label={s.label}
            type="url"
            value={s.href}
            onChange={(href) => onChange({ ...value, socials: value.socials.map((x, j) => (j === i ? { ...x, href: href.trim() } : x)) })}
          />
        ))}
      </Group>
    </>
  )
}

function SettingsEditor({ value, onChange }: { value: SiteContent['settings']; onChange: (v: SiteContent['settings']) => void }) {
  return (
    <>
      <Upload label="favicon" kind="favicon" value={value.favicon} onChange={(favicon) => onChange({ ...value, favicon })} />
      <Group title="footer socials">
        {value.footerSocials.map((s, i) => {
          const patch = (p: Partial<typeof s>) => onChange({ ...value, footerSocials: value.footerSocials.map((x, j) => (j === i ? { ...x, ...p } : x)) })
          return (
            <Card key={s.label} title={s.label}>
              <Check label={`show ${s.label} in footer`} checked={s.show} onChange={(show) => patch({ show })} />
              <Field label={`${s.label} link`} type="url" value={s.href} onChange={(href) => patch({ href: href.trim() })} />
            </Card>
          )
        })}
      </Group>
      <Group title="tracking" hint="paste the IDs from each dashboard. empty = that tag never loads. listed on the privacy page.">
        <Field label="google analytics 4 id" value={value.ga4Id} placeholder="G-…" onChange={(ga4Id) => onChange({ ...value, ga4Id: ga4Id.trim() })} problem={badId('ga4Id', value.ga4Id, 'starts with G-')} />
        <Field label="meta pixel id" value={value.metaPixelId} inputMode="decimal" onChange={(metaPixelId) => onChange({ ...value, metaPixelId: metaPixelId.trim() })} problem={badId('metaPixelId', value.metaPixelId, 'numbers only')} />
        <Field label="google ads tag id" value={value.googleAdsId} placeholder="AW-…" onChange={(googleAdsId) => onChange({ ...value, googleAdsId: googleAdsId.trim() })} problem={badId('googleAdsId', value.googleAdsId, 'starts with AW-')} />
        <Field
          label="google ads checkout conversion label"
          value={value.googleAdsCheckoutLabel}
          onChange={(googleAdsCheckoutLabel) => onChange({ ...value, googleAdsCheckoutLabel: googleAdsCheckoutLabel.trim() })}
          problem={badId('googleAdsCheckoutLabel', value.googleAdsCheckoutLabel, 'letters, numbers, - and _ only')}
          hint="optional. the part after the slash in send_to. fires on checkout click."
        />
      </Group>
    </>
  )
}

/** An ID that won't load: say so (the site ignores it until it's fixed). */
function badId(key: keyof typeof ID_FORMAT, v: string, rule: string) {
  return v.trim() && !ID_FORMAT[key].test(v.trim()) ? `not a valid id (${rule}), so it won't load.` : undefined
}
