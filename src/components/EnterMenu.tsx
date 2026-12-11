import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { Link } from 'react-router-dom'
import { DESTINATIONS } from '../links.ts'

/**
 * "enter" = a menu button that opens a destination choice (beats / music / about / contact).
 * WAI-ARIA menu button pattern: Enter/Space/ArrowDown open on the first item, ArrowUp on the last,
 * arrows + Home/End move, Esc closes and returns focus, Tab closes. Opens on a hard cut.
 */
export default function EnterMenu({ label }: { label: string }) {
  const [open, setOpen] = useState(false)
  const btnRef = useRef<HTMLButtonElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const itemRefs = useRef<(HTMLAnchorElement | null)[]>([])
  const startAt = useRef(0)
  const menuId = useId()

  useEffect(() => {
    if (!open) return
    itemRefs.current[startAt.current]?.focus()
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [open])

  const openAt = (i: number) => {
    startAt.current = i
    setOpen(true)
  }

  const close = (refocus = true) => {
    setOpen(false)
    if (refocus) btnRef.current?.focus()
  }

  const onButtonKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      openAt(0)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      openAt(DESTINATIONS.length - 1)
    }
  }

  const onMenuKey = (e: KeyboardEvent<HTMLUListElement>) => {
    const items = itemRefs.current.filter(Boolean) as HTMLAnchorElement[]
    const i = items.indexOf(document.activeElement as HTMLAnchorElement)
    const go = (n: number) => {
      e.preventDefault()
      items[(n + items.length) % items.length]?.focus()
    }
    if (e.key === 'ArrowDown') go(i + 1)
    else if (e.key === 'ArrowUp') go(i - 1)
    else if (e.key === 'Home') go(0)
    else if (e.key === 'End') go(items.length - 1)
    else if (e.key === 'Escape') {
      e.preventDefault()
      close()
    } else if (e.key === 'Tab') close(false)
  }

  return (
    <div ref={wrapRef} className="relative inline-block">
      <button
        ref={btnRef}
        type="button"
        className="btn-solid min-w-44"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => (open ? close() : openAt(0))}
        onKeyDown={onButtonKey}
      >
        {label}
      </button>
      {open && (
        <ul
          id={menuId}
          role="menu"
          aria-label="choose a destination"
          onKeyDown={onMenuKey}
          className="enter-menu absolute top-[calc(100%+10px)] left-1/2 z-50 w-[min(84vw,300px)] -translate-x-1/2 overflow-hidden rounded-[8px] border border-line bg-ink p-1.5 text-center shadow-[0_24px_60px_rgb(0_0_0/0.6)]"
        >
          {DESTINATIONS.map((d, i) => (
            <li key={d.to} role="none">
              <Link
                ref={(el) => {
                  itemRefs.current[i] = el
                }}
                role="menuitem"
                tabIndex={-1}
                to={d.to}
                onClick={() => setOpen(false)}
                className="flex min-h-14 flex-col items-center justify-center rounded-[6px] px-4 py-2.5 text-bone transition-colors duration-200 ease-hover outline-none hover:bg-ink-3 focus:bg-ink-3"
              >
                <span className="text-2xl leading-tight font-extrabold tracking-[-0.03em] lowercase">{d.label}</span>
                {d.note && <span className="t-small mt-0.5 text-dim lowercase">{d.note}</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
