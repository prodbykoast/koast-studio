import { useEffect, useRef } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import Header from './Header.tsx'
import Footer from './Footer.tsx'
import Grain from './Grain.tsx'
import Analytics from './Analytics.tsx'
import { useReveal } from '../motion/useReveal.ts'
import { CartProvider } from '../cart/CartContext.tsx'
import NowPlaying from '../beats/NowPlaying.tsx'
import { PlayerProvider } from '../beats/player.tsx'
import { useContent } from '../content/ContentContext.tsx'
import { beatstarsUrl } from '../content/defaults.ts'

export default function Layout() {
  const { pathname } = useLocation()
  const mainRef = useRef<HTMLElement>(null)

  // Braces matter: window.scrollTo returns undefined, but an arrow without them would hand
  // React its return value as the effect cleanup. Hard cut to the top on every route change.
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])

  useReveal(mainRef, pathname)
  // home is only the video: no top bar, no footer (the hamburger floats over it)
  const bare = pathname === '/'
  const { beats } = useContent()

  return (
    <CartProvider>
    {/* one player for the whole visit: it sits above the routes, so navigating never restarts it */}
    <PlayerProvider>
    <Analytics />
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[110] focus:rounded-[6px] focus:bg-white focus:px-3 focus:py-2 focus:text-ink"
      >
        skip to content
      </a>
      {!bare && <Header />}
      <main id="main" ref={mainRef} className="flex-1">
        <Outlet />
      </main>
      {!bare && <Footer />}
      <NowPlaying storeUrl={beatstarsUrl(beats.storeId)} />
      <Grain soft={!bare} />
    </div>
    </PlayerProvider>
    </CartProvider>
  )
}
