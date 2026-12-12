import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Link } from 'react-router-dom'
import { DESTINATIONS } from '../links.ts'
import { usingKeyboard } from '../motion/inputModality.ts'

const REDUCED = '(prefers-reduced-motion: reduce)'
const MAX_ROW = 600

type Phase = 'closed' | 'open' | 'closing'

/**
 * "enter" stretches into the destinations row (beats / music / about / contact). Cory's pick, Dec 11.
 *
 * Motion: a gentle spring pill stretch. The pill grows horizontally from the button's width to the
 * row's width (.75s cubic-bezier(.34,1.15,.64,1): a slight overshoot, then it settles), the "enter"
 * label fades and blurs out, and the four words fade in after .3s. Closing is the quick fade it
 * always was (180ms), then the button settles back in. Reduced motion: an instant swap.
 * The pill sits absolutely over the button, centred on the same axis: no layout shift.
 *
 * Keyboard: WAI-ARIA menu button. Enter/Space/ArrowDown open on the first item, ArrowUp on the
 * last; arrows + Home/End move; Esc closes and returns focus; Tab closes.
 */
export default function EnterMenu({ label }: { label: string }) {
  const [phase, setPhase] = useState<Phase>('closed')
  const [stretched, setStretched] = useState(false)
  const [size, setSize] = useState({ from: 0, to: 0, bg: '' })
  const wrapRef = useRef<HTMLDivElement>(null)
  const btnRef = useRef<HTMLButtonElement>(null)
  const itemRefs = useRef<(HTMLAnchorElement | null)[]>([])
  const startAt = useRef(0)
  const refocus = useRef(false)
  const [returning, setReturning] = useState(false)

  const reduced = () => window.matchMedia(REDUCED).matches
  const open = phase !== 'closed'

  const rowWidth = () => {
    const gutter = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--gutter')) || 20
    return Math.min(document.documentElement.clientWidth - 2 * gutter, MAX_ROW)
  }

  const openAt = (i: number) => {
    if (open) return
    const btn = btnRef.current
    if (!btn) return
    startAt.current = i
    setSize({ from: btn.offsetWidth, to: rowWidth(), bg: getComputedStyle(btn).backgroundColor })
    setStretched(reduced())
    setReturning(false)
    setPhase('open')
  }

  // mounted at the button's width; stretch on the next frame so the transition runs
  useLayoutEffect(() => {
    if (phase !== 'open') return
    // keyboard: onto the first (or last) destination. touch/mouse: the row itself, no ring
    const target = usingKeyboard() ? itemRefs.current[startAt.current] : document.getElementById('enter-split')
    target?.focus({ preventScroll: true })
    if (stretched) return
    wrapRef.current?.getBoundingClientRect()
    const id = requestAnimationFrame(() => setStretched(true))
    return () => cancelAnimationFrame(id)
  }, [phase, stretched])

  // keep the row fitted if the screen turns or resizes while open
  useEffect(() => {
    if (!open) return
    const onResize = () => setSize((s) => ({ ...s, to: rowWidth() }))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [open])

  const close = (returnFocus = true) => {
    if (phase !== 'open') return
    refocus.current = returnFocus
    if (reduced()) return finish()
    setPhase('closing')
  }
  const finish = () => {
    setPhase('closed')
    setStretched(false)
    setReturning(!reduced())
  }
  useEffect(() => {
    if (phase !== 'closing') return
    const t = window.setTimeout(finish, 220) // covers a skipped transitionend
    return () => window.clearTimeout(t)
  }, [phase])

  // back from the row: focus returns to the button (it was tabIndex -1 while open)
  useEffect(() => {
    if (phase === 'closed' && refocus.current) {
      btnRef.current?.focus({ preventScroll: true })
      refocus.current = false
    }
  }, [phase])

  // outside tap closes (a menu, not a page)
  useEffect(() => {
    if (phase !== 'open') return
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) close(false)
    }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  })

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
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') go(i + 1)
    else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') go(i - 1)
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
        className={`btn-solid min-w-44 ${open ? 'invisible' : ''} ${returning ? 'enter-return' : ''}`}
        aria-haspopup="menu"
        aria-expanded={phase === 'open'}
        aria-controls="enter-split"
        aria-hidden={open || undefined}
        tabIndex={open ? -1 : 0}
        onClick={() => openAt(0)}
        onKeyDown={onButtonKey}
        onAnimationEnd={() => setReturning(false)}
      >
        <span className="enter-label">{label}</span>
      </button>
      {open && (
        <div
          className="enter-pill"
          data-stretched={stretched || undefined}
          data-closing={phase === 'closing' || undefined}
          style={{ width: stretched ? size.to : size.from, backgroundColor: stretched ? undefined : size.bg || undefined }}
          onTransitionEnd={(e) => e.target === e.currentTarget && e.propertyName === 'opacity' && phase === 'closing' && finish()}
        >
          <span aria-hidden="true" className="enter-pill-label">
            {label}
          </span>
          <ul id="enter-split" role="menu" aria-label="enter" tabIndex={-1} onKeyDown={onMenuKey} className="enter-split outline-none">
            {DESTINATIONS.map((d, i) => (
              <li key={d.to} role="none" className="min-w-0">
                <Link
                  ref={(el) => {
                    itemRefs.current[i] = el
                  }}
                  role="menuitem"
                  tabIndex={-1}
                  to={d.to}
                  className="split-item"
                >
                  <span className="split-label">{d.label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
