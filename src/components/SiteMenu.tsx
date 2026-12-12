import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { NavLink, useLocation } from 'react-router-dom'
import { NAV } from '../links.ts'
import Logo from './Logo.tsx'

/** Three lines, 28px (bumped from 24 for Cory) in a 48px tap target. Lives top-right on every phone page and on the full-screen home at every width. */
export function Hamburger() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true" className="block">
      <path d="M3 6.5h18M3 12h18M3 17.5h18" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

function Close() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true" className="block">
      <path d="M5.5 5.5l13 13M18.5 5.5l-13 13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

/**
 * Menu toggle + full-screen menu. The overlay is portalled to <body>: a backdrop-filter
 * ancestor (the header) would otherwise trap a fixed child. Esc closes, focus returns.
 */
export default function SiteMenu({ className = '', toggleClassName = '' }: { className?: string; toggleClassName?: string }) {
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  const toggleRef = useRef<HTMLButtonElement>(null)
  const firstLinkRef = useRef<HTMLAnchorElement>(null)

  useEffect(() => {
    setOpen(false)
  }, [pathname])

  useEffect(() => {
    if (!open) return
    document.body.style.overflow = 'hidden'
    firstLinkRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        toggleRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = ''
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className={className}>
      <button
        ref={toggleRef}
        type="button"
        className={`icon-btn grid size-12 place-items-center text-bone ${toggleClassName || '-mr-2.5'}`}
        aria-label="open menu"
        aria-expanded={open}
        aria-controls="site-menu"
        onClick={() => setOpen(true)}
      >
        <Hamburger />
      </button>
      {open &&
        createPortal(
          <div
            id="site-menu"
            role="dialog"
            aria-modal="true"
            aria-label="menu"
            className="menu-sheet fixed inset-0 z-[100] flex flex-col overscroll-contain bg-ink"
            style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}
          >
            <div className="gutter flex h-16 shrink-0 items-center justify-between">
              <Logo />
              <button
                type="button"
                className="icon-btn -mr-2.5 grid size-12 place-items-center text-bone"
                aria-label="close menu"
                onClick={() => {
                  setOpen(false)
                  toggleRef.current?.focus()
                }}
              >
                <Close />
              </button>
            </div>
            <nav aria-label="site" className="gutter flex flex-1 flex-col justify-center overflow-y-auto overscroll-contain pb-16">
              <ul className="flex flex-col">
                {NAV.map((item, i) => (
                  <li key={item.to}>
                    <NavLink
                      ref={i === 0 ? firstLinkRef : undefined}
                      to={item.to}
                      end
                      onClick={() => setOpen(false)}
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
