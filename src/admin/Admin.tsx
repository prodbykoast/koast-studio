import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { DEFAULTS, SECTION_KEYS, youtubeId, type SectionKey, type SiteContent } from '../content/defaults.ts'
import { mergeContent } from '../content/merge.ts'
import { usePageTitle } from '../usePageTitle.ts'
import { api, ApiError } from './api.ts'
import { btn, Card, Check, Field, inputClass, ItemControls, move, smallBtn, Upload } from './ui.tsx'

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

  const logout = async () => {
    await api.logout().catch(() => {})
    setStatus('locked')
  }

  return (
    <main className="mx-auto min-h-dvh max-w-3xl px-5 py-12 sm:px-8 sm:py-16">
      <div className="mb-12 flex items-baseline justify-between gap-4">
        <h1 className="text-4xl font-light tracking-tighter lowercase sm:text-5xl">admin.</h1>
        {status === 'open' && (
          <div className="flex gap-6 text-sm lowercase">
            <a href="/" target="_blank" rel="noopener noreferrer" className="link-underline text-mute hover:text-paper">
              view site ↗
            </a>
            <button type="button" onClick={logout} className="link-underline">
              log out
            </button>
          </div>
        )}
      </div>

      {status === 'checking' && <p className="text-sm text-mute lowercase">loading…</p>}
      {status === 'unavailable' && <p className="text-sm text-red-400 lowercase">{message}</p>}
      {status === 'locked' && <Gate onOpen={() => window.location.reload()} />}
      {status === 'open' && <Editor info={info} onExpired={onExpired} />}
    </main>
  )
}

function Gate({ onOpen }: { onOpen: () => void }) {
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!password) return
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
    <form onSubmit={submit} className="max-w-sm space-y-8">
      <div>
        <label htmlFor="admin-password" className="text-xs tracking-[0.15em] text-mute lowercase">
          password
        </label>
        <input
          id="admin-password"
          type="password"
          autoComplete="current-password"
          autoFocus
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className={inputClass}
        />
        {err && <p className="mt-2 text-xs text-red-400 lowercase">{err}</p>}
      </div>
      <button type="submit" className={btn} disabled={busy || !password}>
        {busy ? 'checking…' : 'enter'}
      </button>
    </form>
  )
}

type SaveState = { state: 'idle' | 'saving' | 'saved' | 'error'; msg?: string }

function Editor({ info, onExpired }: { info: { db: boolean; media: boolean }; onExpired: () => void }) {
  const [stored, setStored] = useState<Record<string, unknown> | null>(null)
  const [draft, setDraft] = useState<SiteContent>(DEFAULTS)
  const [saves, setSaves] = useState<Partial<Record<SectionKey, SaveState>>>({})
  const [loadErr, setLoadErr] = useState('')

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
      setSaves((s) => ({ ...s, [key]: { state: 'saved', msg: reset ? 'reset to defaults.' : 'saved. live now.' } }))
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return onExpired()
      setSaves((s) => ({ ...s, [key]: { state: 'error', msg: e instanceof Error ? e.message : 'save failed' } }))
    }
  }

  if (!info.db) return <p className="text-sm text-red-400 lowercase">database not connected (DB binding missing). see docs/admin-setup.md.</p>
  if (loadErr) return <p className="text-sm text-red-400 lowercase">{loadErr}</p>
  if (!stored) return <p className="text-sm text-mute lowercase">loading content…</p>

  const props = (key: SectionKey) => ({
    title: key,
    customized: key in stored,
    save: saves[key] ?? { state: 'idle' as const },
    onSave: () => save(key),
    onReset: () => save(key, true),
  })

  return (
    <div className="space-y-16">
      {!info.media && <p className="text-sm text-red-400 lowercase">media storage not connected (MEDIA_BUCKET binding missing). uploads will fail.</p>}
      <nav aria-label="admin sections" className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-mute lowercase">
        {SECTION_KEYS.map((k) => (
          <a key={k} href={`#admin-${k}`} className="link-underline hover:text-paper">
            {k}
          </a>
        ))}
      </nav>
      <Section {...props('home')}>
        <HomeEditor value={draft.home} onChange={set('home')} />
      </Section>
      <Section {...props('beats')}>
        <BeatsEditor value={draft.beats} onChange={set('beats')} />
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
      <Section {...props('settings')}>
        <SettingsEditor value={draft.settings} onChange={set('settings')} />
      </Section>
    </div>
  )
}

function Section({
  title,
  customized,
  save,
  onSave,
  onReset,
  children,
}: {
  title: string
  customized: boolean
  save: SaveState
  onSave: () => void
  onReset: () => void
  children: ReactNode
}) {
  return (
    <section id={`admin-${title}`} aria-labelledby={`admin-${title}-h`} className="scroll-mt-8 border-t border-line pt-8">
      <div className="mb-8 flex items-baseline justify-between gap-4">
        <h2 id={`admin-${title}-h`} className="text-2xl font-light tracking-tight lowercase">
          {title}.
        </h2>
        <span className="text-xs text-mute lowercase">{customized ? 'customized' : 'using defaults'}</span>
      </div>
      <div className="space-y-8">{children}</div>
      <div className="mt-10 flex flex-wrap items-center gap-5">
        <button type="button" className={btn} onClick={onSave} disabled={save.state === 'saving'}>
          {save.state === 'saving' ? 'saving…' : `save ${title}`}
        </button>
        {customized && (
          <button type="button" className={smallBtn} onClick={onReset} disabled={save.state === 'saving'}>
            reset to defaults
          </button>
        )}
        <p role="status" aria-live="polite" className={`text-sm lowercase ${save.state === 'error' ? 'text-red-400' : 'text-mute'}`}>
          {save.msg ?? ''}
        </p>
      </div>
    </section>
  )
}

// ---- section editors ----

function HomeEditor({ value, onChange }: { value: SiteContent['home']; onChange: (v: SiteContent['home']) => void }) {
  return (
    <>
      <Upload label="background video" kind="video" value={value.video} onChange={(video) => onChange({ ...value, video })} />
      {value.video !== DEFAULTS.home.video && (
        <button type="button" className={smallBtn} onClick={() => onChange({ ...value, video: DEFAULTS.home.video })}>
          use original video
        </button>
      )}
      <Field label="enter button label" value={value.enterLabel} onChange={(enterLabel) => onChange({ ...value, enterLabel })} />
      <Field
        label="enter button goes to"
        value={value.enterTo}
        placeholder="/beats or https://…"
        onChange={(enterTo) => onChange({ ...value, enterTo })}
      />
    </>
  )
}

function BeatsEditor({ value, onChange }: { value: SiteContent['beats']; onChange: (v: SiteContent['beats']) => void }) {
  const setTier = (i: number, patch: Partial<SiteContent['beats']['tiers'][number]>) =>
    onChange({ ...value, tiers: value.tiers.map((t, j) => (j === i ? { ...t, ...patch } : t)) })
  return (
    <>
      <Field label="beatstars store id" value={value.storeId} onChange={(storeId) => onChange({ ...value, storeId: storeId.trim() })} />
      {value.tiers.map((t, i) => (
        <Card key={i}>
          <p className="text-xs text-mute tabular-nums">0{i + 1}</p>
          <Field label="name" value={t.name} onChange={(name) => setTier(i, { name })} />
          <Field label="price (leave empty to hide)" value={t.price} placeholder="$29.99" onChange={(price) => setTier(i, { price })} />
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
    </>
  )
}

function MusicEditor({ value, onChange }: { value: SiteContent['music']; onChange: (v: SiteContent['music']) => void }) {
  const list = value.releases
  const setItem = (i: number, patch: Partial<(typeof list)[number]>) =>
    onChange({ releases: list.map((r, j) => (j === i ? { ...r, ...patch } : r)) })
  return (
    <>
      {list.map((r, i) => (
        <Card key={i}>
          <div className="flex items-baseline justify-between gap-4">
            <p className="text-xs text-mute tabular-nums">0{i + 1}</p>
            <ItemControls
              index={i}
              length={list.length}
              onMove={(a, b) => onChange({ releases: move(list, a, b) })}
              onRemove={() => onChange({ releases: list.filter((_, j) => j !== i) })}
            />
          </div>
          <Field label="title" value={r.title} onChange={(title) => setItem(i, { title })} />
          <Field label="artist" value={r.artist} onChange={(artist) => setItem(i, { artist })} />
          <Field label="youtube url" value={r.url} placeholder="https://youtu.be/…" onChange={(url) => setItem(i, { url: url.trim() })} />
          {r.url && !youtubeId(r.url) && <p className="text-xs text-red-400 lowercase">that doesn't look like a youtube video link.</p>}
          <Upload label="cover image" kind="image" value={r.cover} onChange={(cover) => setItem(i, { cover })} />
        </Card>
      ))}
      <button type="button" className={btn} onClick={() => onChange({ releases: [...list, { title: '', artist: '', url: '', cover: '' }] })}>
        + add release
      </button>
    </>
  )
}

function AboutEditor({ value, onChange }: { value: SiteContent['about']; onChange: (v: SiteContent['about']) => void }) {
  const tiles = value.tiles
  const setTile = (i: number, patch: Partial<(typeof tiles)[number]>) =>
    onChange({ ...value, tiles: tiles.map((t, j) => (j === i ? { ...t, ...patch } : t)) })
  return (
    <>
      <Field
        label="bio (blank line between paragraphs)"
        textarea
        rows={14}
        value={value.bio.join('\n\n')}
        onChange={(b) => onChange({ ...value, bio: b.split(/\n\s*\n/) })}
      />
      <Card>
        <Upload label="hero photo" kind="image" value={value.photo.src} onChange={(src) => onChange({ ...value, photo: { ...value.photo, src } })} />
        <Field label="photo description (alt text)" value={value.photo.alt} onChange={(alt) => onChange({ ...value, photo: { ...value.photo, alt } })} />
        <Field label="photo caption" value={value.photo.caption} onChange={(caption) => onChange({ ...value, photo: { ...value.photo, caption } })} />
      </Card>
      <h3 className="text-sm text-mute lowercase">credential tiles</h3>
      {tiles.map((t, i) => (
        <Card key={i}>
          <div className="flex items-baseline justify-between gap-4">
            <p className="text-xs text-mute tabular-nums">0{i + 1}</p>
            <ItemControls
              index={i}
              length={tiles.length}
              onMove={(a, b) => onChange({ ...value, tiles: move(tiles, a, b) })}
              onRemove={() => onChange({ ...value, tiles: tiles.filter((_, j) => j !== i) })}
            />
          </div>
          <Upload label="tile image" kind="image" value={t.src} onChange={(src) => setTile(i, { src })} />
          <Field label="tile text (what the image says, for screen readers)" value={t.alt} onChange={(alt) => setTile(i, { alt })} />
          <Check label="full width (9:5) instead of square" checked={t.wide} onChange={(wide) => setTile(i, { wide })} />
        </Card>
      ))}
      <button type="button" className={btn} onClick={() => onChange({ ...value, tiles: [...tiles, { src: '', alt: '', wide: false }] })}>
        + add tile
      </button>
    </>
  )
}

function ContactEditor({ value, onChange }: { value: SiteContent['contact']; onChange: (v: SiteContent['contact']) => void }) {
  return (
    <>
      <Field
        label="contact email (form sends to this)"
        type="email"
        value={value.email}
        placeholder="empty = form just shows the thank-you message"
        onChange={(email) => onChange({ ...value, email: email.trim() })}
      />
      <p className="text-xs text-mute/70 lowercase">
        the form has no mail server. with an email set, hitting send opens the visitor's mail app with the message addressed here.
      </p>
      {value.socials.map((s, i) => (
        <Field
          key={s.label}
          label={`${s.label} url (empty = hidden)`}
          value={s.href}
          onChange={(href) => onChange({ ...value, socials: value.socials.map((x, j) => (j === i ? { ...x, href: href.trim() } : x)) })}
        />
      ))}
    </>
  )
}

function SettingsEditor({ value, onChange }: { value: SiteContent['settings']; onChange: (v: SiteContent['settings']) => void }) {
  return (
    <>
      <Upload label="favicon" kind="favicon" value={value.favicon} onChange={(favicon) => onChange({ ...value, favicon })} />
      <h3 className="text-sm text-mute lowercase">footer socials</h3>
      {value.footerSocials.map((s, i) => {
        const patch = (p: Partial<typeof s>) => onChange({ ...value, footerSocials: value.footerSocials.map((x, j) => (j === i ? { ...x, ...p } : x)) })
        return (
          <Card key={s.label}>
            <Check label={`show ${s.label} in footer`} checked={s.show} onChange={(show) => patch({ show })} />
            <Field label={`${s.label} url`} value={s.href} onChange={(href) => patch({ href: href.trim() })} />
          </Card>
        )
      })}
    </>
  )
}
