import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import NavLinks from './NavLinks.tsx'
import Wordmark from './Wordmark.tsx'

export default function Header() {
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()

  useEffect(() => setOpen(false), [pathname])

  useEffect(() => {
    document.body.style.overflow = open ? 'hidden' : ''
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = ''
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-ink/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-5 sm:px-8 lg:px-12">
        <Wordmark className="text-lg" />
        <nav aria-label="primary" className="hidden md:block">
          <NavLinks className="flex gap-7 text-sm" itemClassName="text-mute transition-colors hover:text-paper aria-[current=page]:text-paper" />
        </nav>
        <button
          type="button"
          className="-mr-2 p-2 text-sm md:hidden"
          aria-expanded={open}
          aria-controls="mobile-menu"
          onClick={() => setOpen((v) => !v)}
        >
          {open ? 'close' : 'menu'}
        </button>
      </div>
      {open && (
        <nav id="mobile-menu" aria-label="mobile" className="fixed inset-x-0 top-16 bottom-0 z-40 h-[calc(100dvh-4rem)] bg-ink px-5 pt-8 md:hidden">
          <NavLinks
            className="flex flex-col gap-4 text-4xl font-light tracking-tight"
            itemClassName="text-mute aria-[current=page]:text-paper"
            onNavigate={() => setOpen(false)}
          />
        </nav>
      )}
    </header>
  )
}
