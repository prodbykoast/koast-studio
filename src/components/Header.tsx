import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { NavLink, useLocation } from 'react-router-dom'
import { NAV } from '../links.ts'
import Logo from './Logo.tsx'
import { CONTACT_EMAIL } from '../content/defaults.ts'

export default function Header() {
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
    <>
      <header className="sticky top-0 z-40 border-b border-line bg-ink/85 backdrop-blur-md" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <div className="gutter flex h-16 items-center justify-between gap-6">
          <Logo />
          <nav aria-label="primary" className="hidden md:block">
            <ul className="flex gap-7 text-[0.9375rem]">
              {NAV.map((item) => (
                <li key={item.to}>
                  <NavLink to={item.to} end className="link-quiet text-mute hover:text-bone aria-[current=page]:text-bone">
                    {item.label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
          <button
            ref={toggleRef}
            type="button"
            className="-mr-2 min-h-11 px-2 text-base lowercase text-bone md:hidden"
            aria-expanded={open}
            aria-controls="mobile-menu"
            onClick={() => setOpen((v) => !v)}
          >
            menu
          </button>
        </div>
      </header>

      {/* Portalled to <body>: the header's backdrop-filter would otherwise become the containing
          block for this fixed overlay and trap it under the page content. */}
      {open &&
        createPortal(
          <div
            id="mobile-menu"
            role="dialog"
            aria-modal="true"
            aria-label="menu"
            className="fixed inset-0 z-[100] flex flex-col overscroll-contain bg-ink md:hidden"
            style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}
          >
            <div className="gutter flex h-16 shrink-0 items-center justify-between border-b border-line">
              <Logo />
              <button
                type="button"
                className="-mr-2 min-h-11 px-2 text-base lowercase text-bone"
                onClick={() => {
                  setOpen(false)
                  toggleRef.current?.focus()
                }}
              >
                close
              </button>
            </div>
            <nav aria-label="mobile" className="gutter flex flex-1 flex-col justify-between overflow-y-auto overscroll-contain py-8">
              <ul className="flex flex-col gap-1">
                {NAV.map((item, i) => (
                  <li key={item.to}>
                    <NavLink
                      ref={i === 0 ? firstLinkRef : undefined}
                      to={item.to}
                      end
                      onClick={() => setOpen(false)}
                      className="block text-[clamp(3rem,15vw,5.5rem)] leading-[1.02] font-extrabold tracking-[-0.04em] lowercase text-bone/55 aria-[current=page]:text-bone"
                    >
                      {item.label}
                    </NavLink>
                  </li>
                ))}
              </ul>
              <a href={`mailto:${CONTACT_EMAIL}`} className="link-quiet mt-10 self-start text-mute">
                {CONTACT_EMAIL}
              </a>
            </nav>
          </div>,
          document.body,
        )}
    </>
  )
}
