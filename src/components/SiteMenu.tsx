import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { NavLink, useLocation } from 'react-router-dom'
import { NAV } from '../links.ts'
import { usingKeyboard } from '../motion/inputModality.ts'
import Logo from './Logo.tsx'

/**
 * Three lines, 28px in a 48px tap target. With `open` the lines morph into an X:
 * top and bottom slide to the middle and rotate, the middle fades.
 */
export function Hamburger({ open = false }: { open?: boolean }) {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true" className="burger block" data-open={open || undefined}>
      <path className="burger-top" d="M3 12h18" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <path className="burger-mid" d="M3 12h18" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <path className="burger-bot" d="M3 12h18" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

type Origin = { x: number; y: number; r: number; rect: DOMRect }

/** The toggle's centre, and the radius that reaches the farthest corner of the screen from it. */
function originOf(el: HTMLElement): Origin {
  const rect = el.getBoundingClientRect()
  const x = rect.left + rect.width / 2
  const y = rect.top + rect.height / 2
  const w = window.innerWidth
  const h = window.innerHeight
  const r = Math.ceil(Math.max(Math.hypot(x, y), Math.hypot(w - x, y), Math.hypot(x, h - y), Math.hypot(w - x, h - y))) + 2
  return { x, y, r, rect }
}

/**
 * Menu toggle + full-screen menu. The menu grows out of the toggle as a circle (clip-path,
 * 550ms brand ease) and shrinks back into it on close; reduced motion gets a plain fade.
 * The overlay is portalled to <body> (a backdrop-filter ancestor would trap a fixed child)
 * and carries its own copy of the button at the toggle's exact spot, so the button is
 * always on top and tappable. Esc closes, focus returns.
 */
export default function SiteMenu({ className = '', toggleClassName = '' }: { className?: string; toggleClassName?: string }) {
  const [mounted, setMounted] = useState(false) // overlay in the DOM (true through the close animation)
  const [shown, setShown] = useState(false) // target state: open circle / X
  const [origin, setOrigin] = useState<Origin | null>(null)
  const { pathname } = useLocation()
  const toggleRef = useRef<HTMLButtonElement>(null)
  const firstLinkRef = useRef<HTMLAnchorElement>(null)
  const sheetRef = useRef<HTMLDivElement>(null)

  const open = () => {
    if (!toggleRef.current) return
    setOrigin(originOf(toggleRef.current))
    setMounted(true)
  }
  const close = useCallback((refocus = true) => {
    setShown(false)
    if (refocus) toggleRef.current?.focus({ preventScroll: true })
  }, [])

  // mounted at radius 0, then grow on the next frame so the transition runs
  useLayoutEffect(() => {
    if (!mounted) return
    sheetRef.current?.getBoundingClientRect()
    const id = requestAnimationFrame(() => setShown(true))
    return () => cancelAnimationFrame(id)
  }, [mounted])

  // a route change (menu link tapped) closes; the new page shows through the shrinking circle
  useEffect(() => {
    close(false)
  }, [pathname, close])

  useEffect(() => {
    if (!mounted) return
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    const onResize = () => toggleRef.current && setOrigin(originOf(toggleRef.current))
    window.addEventListener('keydown', onKey)
    window.addEventListener('resize', onResize)
    return () => {
      document.body.style.overflow = ''
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', onResize)
    }
  }, [mounted, close])

  useEffect(() => {
    // keyboard: straight to the first link. touch/mouse: the menu itself (no ring), so nothing looks selected
    if (shown) (usingKeyboard() ? firstLinkRef.current : sheetRef.current)?.focus({ preventScroll: true })
  }, [shown])

  // unmount once the close animation has finished (the timer covers a skipped transitionend)
  useEffect(() => {
    if (shown || !mounted) return
    const t = window.setTimeout(() => setMounted(false), 700)
    return () => window.clearTimeout(t)
  }, [shown, mounted])

  const clip = origin ? `circle(${shown ? origin.r : 0}px at ${origin.x}px ${origin.y}px)` : undefined

  return (
    <div className={className}>
      <button
        ref={toggleRef}
        type="button"
        className={`icon-btn grid size-12 place-items-center text-bone ${toggleClassName || '-mr-2.5'}`}
        aria-label="open menu"
        aria-expanded={shown}
        aria-controls="site-menu"
        onClick={open}
      >
        <Hamburger open={shown} />
      </button>
      {mounted &&
        origin &&
        createPortal(
          <div
            ref={sheetRef}
            id="site-menu"
            role="dialog"
            aria-modal="true"
            aria-label="menu"
            tabIndex={-1}
            data-shown={shown || undefined}
            className="menu-sheet fixed inset-0 z-[100] flex flex-col overscroll-contain bg-ink outline-none"
            style={{ clipPath: clip, WebkitClipPath: clip, paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}
            onTransitionEnd={(e) => e.target === e.currentTarget && !shown && setMounted(false)}
          >
            <div className="gutter flex h-16 shrink-0 items-center">
              <Logo />
            </div>
            {/* the same button, at the toggle's exact spot, above the menu */}
            <button
              type="button"
              className="icon-btn fixed grid place-items-center text-bone"
              style={{ left: origin.rect.left, top: origin.rect.top, width: origin.rect.width, height: origin.rect.height }}
              aria-label="close menu"
              aria-expanded={shown}
              aria-controls="site-menu"
              onClick={() => close()}
            >
              <Hamburger open={shown} />
            </button>
            <nav aria-label="site" className="gutter flex flex-1 flex-col justify-center overflow-y-auto overscroll-contain pb-16">
              <ul className="fade-group flex flex-col">
                {NAV.map((item, i) => (
                  <li key={item.to}>
                    <NavLink
                      ref={i === 0 ? firstLinkRef : undefined}
                      to={item.to}
                      end
                      onClick={() => close(false)}
                      className="menu-link block text-[clamp(3rem,15vw,7rem)] leading-[1] font-extrabold tracking-[-0.045em] lowercase"
                    >
                      {item.label}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </nav>
          </div>,
          document.body,
        )}
    </div>
  )
}
