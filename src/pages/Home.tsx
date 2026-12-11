import { useEffect, useRef } from 'react'
import EnterMenu from '../components/EnterMenu.tsx'
import { DEFAULT_POSTER, DEFAULT_VIDEO } from '../content/defaults.ts'
import { useContent } from '../content/ContentContext.tsx'
import { gsap, MOTION_OK, useGSAP } from '../motion/gsap.ts'
import { usePageTitle } from '../usePageTitle.ts'

export default function Home() {
  usePageTitle()
  const { home, contact } = useContent()
  const videoRef = useRef<HTMLVideoElement>(null)
  const heroRef = useRef<HTMLElement>(null)
  const isDefault = home.video === DEFAULT_VIDEO

  // React sets `muted` as a property, not an attribute; some browsers (iOS Safari, strict
  // autoplay policies) then refuse autoplay. Force muted + kick playback explicitly.
  useEffect(() => {
    const v = videoRef.current
    if (!v) return
    v.muted = true
    v.defaultMuted = true
    v.setAttribute('muted', '')
    const play = () => {
      v.play().catch(() => {})
    }
    if (v.readyState >= 2) play()
    else v.addEventListener('canplay', play, { once: true })
    return () => v.removeEventListener('canplay', play)
  }, [home.video])

  // Hero entrance: logo, label, actions rise in on ease-out-quint. Reduced motion: no animation.
  useGSAP(
    () => {
      const mm = gsap.matchMedia()
      mm.add(MOTION_OK, () => {
        gsap.from('[data-hero]', { autoAlpha: 0, y: 20, duration: 0.7, ease: 'outQuint', stagger: 0.09, delay: 0.05 })
      })
      return () => mm.revert()
    },
    { scope: heroRef },
  )

  const socials = contact.socials.filter((s) => s.href)

  return (
    <section
      ref={heroRef}
      aria-label="koast.studio"
      className="relative isolate flex min-h-[560px] flex-col overflow-hidden bg-ink"
      style={{ height: 'calc(100svh - var(--header-h))' }}
    >
      <video
        key={home.video}
        ref={videoRef}
        className="absolute inset-0 -z-10 h-full w-full bg-ink object-cover"
        autoPlay
        muted
        loop
        playsInline
        preload="auto"
        poster={isDefault ? DEFAULT_POSTER : undefined}
        aria-hidden="true"
      >
        <source src={home.video} type="video/mp4" />
        {/* Default video also ships as VP9 WebM: picked only by browsers that can't play H.264 mp4. */}
        {isDefault && <source src="/assets/koast-background.webm" type="video/webm" />}
      </video>
      <div className="absolute inset-0 -z-10 bg-ink/60" aria-hidden="true" />

      <div className="gutter flex flex-1 flex-col items-center justify-center text-center">
        <h1 data-hero className="w-[min(78vw,720px)]">
          <img
            src="/assets/koast.studio-logo.png"
            alt="koast.studio"
            width={1056}
            height={332}
            fetchPriority="high"
            className="h-auto w-full"
          />
        </h1>
        <p data-hero className="mt-5 text-[15px] text-bone lowercase">
          producer · songwriter · engineer
        </p>
        <div data-hero className="relative z-20 mt-10">
          <EnterMenu label={home.enterLabel || 'enter'} />
        </div>
        {socials.length > 0 && (
          <ul data-hero className="mt-8 flex flex-wrap justify-center gap-x-6 gap-y-2 text-[15px]">
            {socials.map((s) => (
              <li key={s.label}>
                <a href={s.href} target="_blank" rel="noopener noreferrer" className="link-quiet">
                  {s.label}
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
