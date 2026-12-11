import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import NavLinks from '../components/NavLinks.tsx'
import { DEFAULT_VIDEO } from '../content/defaults.ts'
import { useContent } from '../content/ContentContext.tsx'
import { usePageTitle } from '../usePageTitle.ts'

const isExternal = (to: string) => /^https?:\/\//.test(to)

export default function Home() {
  usePageTitle()
  const { home } = useContent()
  const videoRef = useRef<HTMLVideoElement>(null)

  // React sets `muted` as a property, not an attribute; some browsers (iOS Safari, strict
  // autoplay policies) then refuse autoplay. Force muted + kick playback explicitly.
  useEffect(() => {
    const v = videoRef.current
    if (!v) return
    v.muted = true
    v.defaultMuted = true
    v.setAttribute('muted', '')
    const play = () => v.play().catch(() => {})
    if (v.readyState >= 2) play()
    else v.addEventListener('canplay', play, { once: true })
    return () => v.removeEventListener('canplay', play)
  }, [home.video])

  const enterClass =
    'mt-10 inline-flex items-center justify-center border border-paper/80 px-10 py-3 text-sm tracking-[0.2em] lowercase transition-colors duration-300 hover:bg-paper hover:text-ink'

  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden bg-ink">
      <video
        key={home.video}
        ref={videoRef}
        className="absolute inset-0 h-full w-full bg-ink object-cover"
        autoPlay
        muted
        loop
        playsInline
        preload="auto"
        aria-hidden="true"
      >
        <source src={home.video} type="video/mp4" />
        {/* Default video also ships as VP9 WebM: picked only by browsers that can't play H.264 mp4. */}
        {home.video === DEFAULT_VIDEO && <source src="/assets/koast-background.webm" type="video/webm" />}
      </video>
      <div className="absolute inset-0 bg-ink/55" aria-hidden="true" />

      <main className="relative z-10 flex flex-1 flex-col items-center justify-center px-5 text-center">
        <h1 className="text-[clamp(2.75rem,13vw,9rem)] leading-none font-medium tracking-tighter lowercase">
          koast.studio
        </h1>
        {isExternal(home.enterTo) ? (
          <a href={home.enterTo} className={enterClass}>
            {home.enterLabel}
          </a>
        ) : (
          <Link to={home.enterTo} className={enterClass}>
            {home.enterLabel}
          </Link>
        )}
      </main>

      <footer className="relative z-10 px-5 pb-6 sm:pb-8">
        <nav aria-label="footer">
          <NavLinks
            className="flex flex-wrap justify-center gap-x-5 gap-y-2 text-xs text-paper/70 sm:gap-x-7 sm:text-sm"
            itemClassName="transition-colors hover:text-paper"
          />
        </nav>
      </footer>
    </div>
  )
}
