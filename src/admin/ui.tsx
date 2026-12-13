import { useId, useState, type ReactNode } from 'react'
import { api } from './api.ts'

// Admin building blocks, drawn from the site's own system: .field inputs, .t-label labels,
// .btn-solid / .btn-line buttons, hairline panels. Black / white / cream only (errors included).

export const labelClass = 't-label block'

/** Error / warning line: bone text behind a bone rule, no colour. */
export function Problem({ children }: { children: ReactNode }) {
  return <p className="t-small mt-2 border-l-2 border-bone pl-3 text-bone lowercase">{children}</p>
}

export function Hint({ children }: { children: ReactNode }) {
  return <p className="t-small mt-2 text-dim lowercase">{children}</p>
}

export function Field({
  label,
  value,
  onChange,
  textarea,
  placeholder,
  rows = 4,
  type = 'text',
  hint,
  problem,
  inputMode,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  textarea?: boolean
  placeholder?: string
  rows?: number
  type?: string
  hint?: ReactNode
  problem?: ReactNode
  inputMode?: 'url' | 'email' | 'text' | 'decimal'
}) {
  const id = useId()
  const hintId = `${id}-hint`
  const describedBy = hint || problem ? hintId : undefined
  return (
    <div className="min-w-0">
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      {textarea ? (
        <textarea
          id={id}
          rows={rows}
          value={value}
          placeholder={placeholder}
          aria-invalid={problem ? true : undefined}
          aria-describedby={describedBy}
          onChange={(e) => onChange(e.target.value)}
          className="field resize-y leading-relaxed"
        />
      ) : (
        <input
          id={id}
          type={type}
          value={value}
          placeholder={placeholder}
          inputMode={inputMode}
          spellCheck={type === 'url' ? false : undefined}
          autoCapitalize={type === 'url' ? 'off' : undefined}
          aria-invalid={problem ? true : undefined}
          aria-describedby={describedBy}
          onChange={(e) => onChange(e.target.value)}
          className="field"
        />
      )}
      {(hint || problem) && (
        <div id={hintId}>
          {problem && <Problem>{problem}</Problem>}
          {hint && <Hint>{hint}</Hint>}
        </div>
      )}
    </div>
  )
}

export function Select({ label, value, options, onChange, hint }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void; hint?: ReactNode }) {
  const id = useId()
  return (
    <div className="min-w-0">
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className="field admin-select">
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {hint && <Hint>{hint}</Hint>}
    </div>
  )
}

export function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 text-bone lowercase">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="admin-check" />
      {label}
    </label>
  )
}

const ACCEPT = {
  video: 'video/mp4',
  image: 'image/jpeg,image/png,image/webp,image/avif,image/gif',
  favicon: 'image/x-icon,image/vnd.microsoft.icon,image/png,.ico',
}
const HINT = {
  video: 'mp4 (h.264), max 95 mb. keep it ~1080p, under ~10 mb.',
  image: 'jpg, png, webp, avif or gif, max 10 mb.',
  favicon: 'ico or png, max 1 mb.',
}

export function Upload({
  label,
  kind,
  value,
  onChange,
  hint,
  square,
}: {
  label: string
  kind: 'video' | 'image' | 'favicon'
  value: string
  onChange: (url: string) => void
  hint?: ReactNode
  square?: boolean
}) {
  const id = useId()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const onFile = async (input: HTMLInputElement) => {
    const file = input.files?.[0]
    if (!file) return
    setBusy(true)
    setErr('')
    try {
      const { url } = await api.upload(file, kind)
      onChange(url)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'upload failed')
    } finally {
      setBusy(false)
      input.value = '' // the same file can be picked again after an error
    }
  }

  const preview =
    kind === 'video' ? (
      <video src={value} muted playsInline controls preload="metadata" className="aspect-video w-full max-w-64 rounded-[6px] bg-ink-3 object-cover" />
    ) : (
      <Preview key={value} src={value} className={`${kind === 'favicon' ? 'size-10' : square ? 'size-24' : 'h-24 w-auto max-w-40'} rounded-[6px] bg-ink-3 object-cover`} />
    )

  return (
    <div className="min-w-0">
      <span className={labelClass} data-find>
        {label}
      </span>
      <div className="mt-2 flex flex-wrap items-center gap-4">
        {value ? preview : <span className={`${kind === 'video' ? 'aspect-video w-40' : 'size-24'} panel block`} aria-hidden="true" />}
        <div className="min-w-0 flex-1 basis-48">
          <p className="t-small truncate text-dim" title={value}>
            {value || 'none'}
          </p>
          <label htmlFor={id} className={`btn-line mt-2 cursor-pointer ${busy ? 'pointer-events-none opacity-50' : ''}`}>
            {busy ? 'uploading…' : value ? 'replace' : 'upload'}
          </label>
          <input id={id} type="file" accept={ACCEPT[kind]} className="sr-only" disabled={busy} onChange={(e) => onFile(e.currentTarget)} />
        </div>
      </div>
      {err && <Problem>{err}</Problem>}
      <Hint>{hint ? <>{hint} </> : null}{HINT[kind]}</Hint>
    </div>
  )
}

/** Image preview that says so when the file is missing, instead of a broken-image icon. */
function Preview({ src, className }: { src: string; className: string }) {
  const [missing, setMissing] = useState(false)
  if (missing)
    return (
      <span className="panel t-label flex size-24 items-center justify-center p-2 text-center" role="img" aria-label="file not found">
        file not found
      </span>
    )
  return <img src={src} alt="" className={className} onError={() => setMissing(true)} />
}

/** Up / down / remove controls for list items. */
export function ItemControls({ index, length, onMove, onRemove, noun }: { index: number; length: number; onMove: (from: number, to: number) => void; onRemove: () => void; noun: string }) {
  const n = index + 1
  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" className="btn-line admin-mini" disabled={index === 0} onClick={() => onMove(index, index - 1)} aria-label={`move ${noun} ${n} up`}>
        ↑
      </button>
      <button type="button" className="btn-line admin-mini" disabled={index === length - 1} onClick={() => onMove(index, index + 1)} aria-label={`move ${noun} ${n} down`}>
        ↓
      </button>
      <button
        type="button"
        className="btn-line admin-mini"
        aria-label={`remove ${noun} ${n}`}
        onClick={() => {
          if (window.confirm(`remove ${noun} ${n}? it's gone from the site once you save.`)) onRemove()
        }}
      >
        remove
      </button>
    </div>
  )
}

export function move<T>(list: T[], from: number, to: number): T[] {
  const next = list.slice()
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item)
  return next
}

/** One item in a list (a kit, a credit, a release). */
export function Card({ n, title = '', controls, children }: { n?: number; title?: string; controls?: ReactNode; children: ReactNode }) {
  return (
    <div className="panel p-4 sm:p-6" data-card>
      {(n !== undefined || title || controls) && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <p className="flex min-w-0 max-w-full items-baseline gap-3">
            {n !== undefined && <span className="t-small text-dim tabular-nums">{String(n).padStart(2, '0')}</span>}
            <span className="t-title truncate" data-find data-find-title>
              {title.trim() || 'untitled'}
            </span>
          </p>
          {controls}
        </div>
      )}
      <div className="grid gap-6">{children}</div>
    </div>
  )
}

/** A labelled group inside a section (e.g. "stats", "sounds heard on"). */
export function Group({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="grid gap-5 border-t border-line pt-6" data-group>
      <div>
        <h3 className="t-title lowercase">{title}</h3>
        {hint && <Hint>{hint}</Hint>}
      </div>
      {children}
    </div>
  )
}

/** Two fields side by side from tablet up. */
export function Pair({ children }: { children: ReactNode }) {
  return <div className="grid gap-6 sm:grid-cols-2">{children}</div>
}

export const isHttp = (v: string) => /^https?:\/\/\S+$/i.test(v.trim())
