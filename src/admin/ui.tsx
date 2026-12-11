import { useId, useState, type ReactNode } from 'react'
import { api } from './api.ts'

export const inputClass =
  'mt-2 block w-full border-0 border-b border-line bg-transparent px-0 py-2 text-base text-paper placeholder:text-mute/60 focus:border-paper focus:outline-none focus:ring-0'

export const btn =
  'border border-paper/80 px-5 py-2 text-xs tracking-[0.2em] lowercase transition-colors duration-300 hover:bg-paper hover:text-ink disabled:cursor-not-allowed disabled:opacity-40'

export const smallBtn = 'text-xs text-mute lowercase transition-colors hover:text-paper disabled:opacity-30'

export function Field({
  label,
  value,
  onChange,
  textarea,
  placeholder,
  rows = 4,
  type = 'text',
}: {
  label: string
  value: string
  onChange: (v: string) => void
  textarea?: boolean
  placeholder?: string
  rows?: number
  type?: string
}) {
  const id = useId()
  return (
    <div>
      <label htmlFor={id} className="text-xs tracking-[0.15em] text-mute lowercase">
        {label}
      </label>
      {textarea ? (
        <textarea id={id} rows={rows} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className={`${inputClass} resize-y`} />
      ) : (
        <input id={id} type={type} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className={inputClass} />
      )}
    </div>
  )
}

export function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm lowercase">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="accent-white" />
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
}: {
  label: string
  kind: 'video' | 'image' | 'favicon'
  value: string
  onChange: (url: string) => void
}) {
  const id = useId()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const onFile = async (file: File | undefined) => {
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
    }
  }

  return (
    <div>
      <span className="text-xs tracking-[0.15em] text-mute lowercase">{label}</span>
      <div className="mt-2 flex flex-wrap items-center gap-4">
        {value &&
          (kind === 'video' ? (
            <video src={value} muted playsInline controls className="h-24 w-40 bg-line object-cover" />
          ) : (
            <img src={value} alt="" className={`${kind === 'favicon' ? 'h-8 w-8' : 'h-24 w-24'} bg-line object-cover`} />
          ))}
        <div className="min-w-0 flex-1 space-y-1">
          <p className="truncate text-xs text-mute">{value || 'none'}</p>
          <label htmlFor={id} className={`${btn} inline-block cursor-pointer ${busy ? 'opacity-40' : ''}`}>
            {busy ? 'uploading…' : 'upload new'}
          </label>
          <input id={id} type="file" accept={ACCEPT[kind]} className="sr-only" disabled={busy} onChange={(e) => onFile(e.target.files?.[0])} />
          <p className="text-xs text-mute/70 lowercase">{HINT[kind]}</p>
          {err && <p className="text-xs text-red-400">{err}</p>}
        </div>
      </div>
    </div>
  )
}

/** Up / down / remove controls for list items. */
export function ItemControls({ index, length, onMove, onRemove }: { index: number; length: number; onMove: (from: number, to: number) => void; onRemove: () => void }) {
  return (
    <div className="flex gap-4">
      <button type="button" className={smallBtn} disabled={index === 0} onClick={() => onMove(index, index - 1)}>
        ↑ up
      </button>
      <button type="button" className={smallBtn} disabled={index === length - 1} onClick={() => onMove(index, index + 1)}>
        ↓ down
      </button>
      <button type="button" className={`${smallBtn} hover:text-red-400`} onClick={onRemove}>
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

export function Card({ children }: { children: ReactNode }) {
  return <div className="space-y-5 border border-line p-5">{children}</div>
}
