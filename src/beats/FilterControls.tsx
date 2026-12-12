import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { Filters, Group, Option } from './filters.ts'
import { SORTS, type SortId } from './filters.ts'

/* ---------- the one filters control: sliders icon, label, active count ---------- */

export function FilterButton({ count, open, disabled, onClick }: { count: number; open: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-label={count ? `filters, ${count} active` : 'filters'}
      data-testid="filters-button"
      className="btn-line filter-btn min-h-12 w-full justify-between gap-3 px-3.5 lg:w-auto lg:justify-center"
    >
      <span className="inline-flex items-center gap-2.5">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" className="text-dim">
          <path d="M2 4.5h7M13 4.5h1M2 11.5h1M7 11.5h7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          <circle cx="11" cy="4.5" r="1.75" stroke="currentColor" strokeWidth="1.5" />
          <circle cx="5" cy="11.5" r="1.75" stroke="currentColor" strokeWidth="1.5" />
        </svg>
        <span>filters</span>
      </span>
      {count > 0 && (
        <span className="filter-count" aria-hidden="true">
          {count}
        </span>
      )}
    </button>
  )
}

/* ---------- chip ---------- */

export function Chip({
  pressed,
  disabled,
  onClick,
  children,
  count,
  label,
}: {
  pressed: boolean
  disabled?: boolean
  onClick: () => void
  children: ReactNode
  count?: number
  label?: string
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="chip inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3 text-sm whitespace-nowrap lowercase tabular-nums"
    >
      {children}
      {count != null && <span className="chip-n text-xs">{count}</span>}
    </button>
  )
}

/* ---------- the three filter groups (inline on desktop, in the sheet on phone) ---------- */

const GROUPS: { id: Exclude<Group, 'tag'>; label: string }[] = [
  { id: 'bpm', label: 'bpm' },
  { id: 'key', label: 'key' },
  { id: 'price', label: 'price' },
]

export function FilterGroups({
  facets,
  filters,
  onToggle,
  className = '',
}: {
  facets: Record<'bpm' | 'key' | 'price', Option[]>
  filters: Filters
  onToggle: (g: Group, id: string) => void
  className?: string
}) {
  return (
    <div className={className}>
      {GROUPS.map((g) => (
        <fieldset key={g.id} className={`filter-group filter-group--${g.id} min-w-0`}>
          <legend className="t-label mb-3">{g.label}</legend>
          <div className="chip-group flex flex-wrap gap-2">
            {facets[g.id].map((o) => {
              const on = filters[g.id].includes(o.id)
              return (
                <Chip key={o.id} pressed={on} disabled={!on && o.n === 0} count={o.n} onClick={() => onToggle(g.id, o.id)} label={`${g.label} ${o.label}, ${o.n} beats`}>
                  {o.label}
                </Chip>
              )
            })}
          </div>
        </fieldset>
      ))}
    </div>
  )
}

/* ---------- search ---------- */

export function SearchField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  // The box owns its text. The URL commits a beat later than the keystroke, so binding the
  // input straight to it snapped the box back to a stale value and dropped characters.
  const [text, setText] = useState(value)
  // outside changes (clear all, pill removal, back button) land only while the visitor isn't typing here
  useEffect(() => {
    if (document.activeElement !== ref.current) setText(value)
  }, [value])
  const change = (v: string) => {
    setText(v)
    onChange(v)
  }

  // "/" jumps to search (desktop keyboards), unless the visitor is already typing somewhere
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && !t.isContentEditable) {
        e.preventDefault()
        ref.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div className="relative min-w-0 flex-1">
      <label htmlFor="beat-search" className="sr-only">
        search beats by title, artist or tag
      </label>
      <svg className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-dim" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <circle cx="7" cy="7" r="5.25" stroke="currentColor" strokeWidth="1.5" />
        <path d="m11 11 3.5 3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
      <input
        ref={ref}
        id="beat-search"
        type="search"
        inputMode="search"
        enterKeyHint="search"
        autoComplete="off"
        spellCheck={false}
        value={text}
        onChange={(e) => change(e.target.value)}
        placeholder="search title, artist, tag"
        className="field search-field mt-0 pr-11 pl-10"
      />
      {text && (
        <button type="button" onClick={() => (change(''), ref.current?.focus())} aria-label="clear search" className="absolute top-0 right-0 grid size-12 place-items-center text-mute">
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
            <path d="m3 3 8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
      )}
    </div>
  )
}

/* ---------- sort ---------- */

export function SortSelect({
  value,
  onChange,
  options = SORTS,
}: {
  value: SortId
  onChange: (v: SortId) => void
  options?: readonly { id: SortId; label: string }[]
}) {
  return (
    <label className="btn-line relative min-h-12 w-full justify-between gap-2 px-3.5 lg:w-60">
      <span className="text-dim">sort</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as SortId)}
        className="min-w-0 flex-1 cursor-pointer appearance-none bg-transparent pr-5 text-right text-bone outline-none"
        aria-label="sort beats"
      >
        {options.map((s) => (
          <option key={s.id} value={s.id}>
            {s.label}
          </option>
        ))}
      </select>
      <svg className="pointer-events-none absolute right-3.5 text-dim" width="10" height="6" viewBox="0 0 10 6" aria-hidden="true">
        <path d="m1 1 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    </label>
  )
}

/* ---------- filter panel: bottom sheet on phone, right-hand drawer on desktop ---------- */

export function FilterSheet({
  open,
  onClose,
  resultCount,
  onClear,
  canClear,
  children,
}: {
  open: boolean
  onClose: () => void
  resultCount: number
  onClear: () => void
  canClear: boolean
  children: ReactNode
}) {
  const panelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const prev = document.activeElement as HTMLElement | null
    document.body.style.overflow = 'hidden'
    panelRef.current?.querySelector<HTMLElement>('button, select, input')?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'Tab' && panelRef.current) {
        // keep focus inside the sheet
        const f = [...panelRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), select, input')]
        if (!f.length) return
        const first = f[0]
        const last = f[f.length - 1]
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = ''
      window.removeEventListener('keydown', onKey)
      prev?.focus()
    }
  }, [open, onClose])

  if (!open) return null

  // Portalled: the sticky toolbar's backdrop-filter would otherwise trap this fixed sheet.
  return createPortal(
    <div className="fixed inset-0 z-[90]" role="dialog" aria-modal="true" aria-labelledby="filter-sheet-title">
      <div className="sheet-backdrop absolute inset-0 bg-ink/70" onClick={onClose} aria-hidden="true" />
      <div
        ref={panelRef}
        className="sheet absolute inset-x-0 bottom-0 flex max-h-[88dvh] flex-col rounded-t-[8px] border-t border-line bg-ink-3 lg:inset-y-0 lg:right-0 lg:left-auto lg:max-h-none lg:w-[420px] lg:rounded-none lg:border-t-0 lg:border-l"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className="gutter flex h-14 shrink-0 items-center justify-between border-b border-line lg:h-16 lg:px-7">
          <h2 id="filter-sheet-title" className="t-title lowercase">
            filters
          </h2>
          <button type="button" onClick={onClose} className="-mr-2 min-h-11 px-2 text-base text-bone lowercase">
            close
          </button>
        </div>
        <div className="gutter flex-1 overflow-y-auto overscroll-contain py-6 lg:px-7 lg:py-8">{children}</div>
        <div className="gutter grid shrink-0 grid-cols-[auto_1fr] gap-3 border-t border-line py-3 lg:px-7 lg:py-4">
          <button type="button" onClick={onClear} disabled={!canClear} className="btn-line min-h-12 px-4 disabled:opacity-40">
            clear all
          </button>
          <button type="button" onClick={onClose} className="btn-solid">
            show {resultCount} {resultCount === 1 ? 'beat' : 'beats'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
