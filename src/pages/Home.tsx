import { useEffect, useRef, useState } from 'react'
import EnterMenu from '../components/EnterMenu.tsx'
import SiteMenu from '../components/SiteMenu.tsx'
import SocialIcons from '../components/SocialIcons.tsx'
import { DEFAULT_POSTER, DEFAULT_VIDEO } from '../content/defaults.ts'
import { useContent } from '../content/ContentContext.tsx'
import { gsap, MOTION_OK, useGSAP } from '../motion/gsap.ts'
import { usePageMeta } from '../usePageMeta.ts'
import { PAGES } from '../seo.ts'

export default function Home() {
  usePageMeta(PAGES.home)
  const { home, contact } = useContent()
  const videoRef = useRef<HTMLVideoElement>(null)
  const heroRef = useRef<HTMLElement>(null)
  const isDefault = home.video === DEFAULT_VIDEO
  // still: the uploaded poster if set, else the built-in one for the built-in video (an uploaded
  // video with no poster just starts on black, never on a frame from a different video)
  const still = home.poster.trim() || (isDefault ? DEFAULT_POSTER : '')
  // The still covers the video until frames actually move. If autoplay is blocked (iOS Low Power
  // Mode, data saver) it simply stays: a clean still hero, never a play button.
  const [playing, setPlaying] = useState(false)

  // React sets `muted` as a property, not an attribute; some browsers (iOS Safari, strict
  // autoplay policies) then refuse autoplay. Force muted + kick playback explicitly.
  useEffect(() => {
    const v = videoRef.current
    if (!v) return
    v.muted = true
    v.defaultMuted = true
    v.setAttribute('muted', '')
    setPlaying(false)
    const onPlaying = () => setPlaying(true)
    v.addEventListener('playing', onPlaying)
    if (!v.paused && v.currentTime > 0) setPlaying(true)
    const play = () => {
      v.play().catch(() => {})
    }
    if (v.readyState >= 2) play()
    else v.addEventListener('canplay', play, { once: true })
    return () => {
      v.removeEventListener('canplay', play)
      v.removeEventListener('playing', onPlaying)
    }
  }, [home.video])

  // Hero entrance: logo, label, actions rise in on ease-out-quint. Reduced motion: no animation.
  useGSAP(
    () => {
      const mm = gsap.matchMedia()
      mm.add(MOTION_OK, () => {
        // choreographed tier (animate skill): 800ms ease-out-quint, 80ms stagger, plays once
        gsap.from('[data-enter]', { autoAlpha: 0, y: 20, duration: 0.8, ease: 'outQuint', stagger: 0.08, delay: 0.05 })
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
      className="home-hero relative isolate flex min-h-[480px] flex-col overflow-hidden bg-ink"
    >
      <SiteMenu
        className="absolute top-0 right-0 z-30"
        toggleClassName="mt-[calc(env(safe-area-inset-top)+8px)] mr-[calc(var(--gutter)-10px)]"
      />
      <video draggable={false}
        key={home.video}
        ref={videoRef}
        className="absolute inset-0 -z-10 h-full w-full bg-ink object-cover"
        autoPlay
        muted
        loop
        playsInline
        preload="auto"
        disablePictureInPicture
        disableRemotePlayback
        tabIndex={-1}
        aria-hidden="true"
      >
        <source src={home.video} type="video/mp4" />
        {/* Default video also ships as VP9 WebM: picked only by browsers that can't play H.264 mp4. */}
        {isDefault && <source src="/assets/koast-background.webm" type="video/webm" />}
      </video>
      {still && (
        <img draggable={false}
          key={still}
          src={still}
          alt=""
          aria-hidden="true"
          decoding="async"
          fetchPriority="high"
          data-hero-still={playing ? 'hidden' : 'shown'}
          className={`hero-still absolute inset-0 -z-10 h-full w-full object-cover ${playing ? 'opacity-0' : 'opacity-100'}`}
        />
      )}
      <div className="absolute inset-0 -z-10 bg-ink/72" aria-hidden="true" />

      <div className="home-group gutter flex flex-1 flex-col items-center justify-center text-center">
        {/* koast.studio-logo-hero.png is the logo trimmed to its ink (crop 38,37 to 1013,294 of the
            1056x332 original, whose ~11% transparent top/bottom margin made the logo-to-pill gap read
            bigger than it was). Same visible size as before: min(80vw,680px) * 975/1056.
            Optical centering: the "koast" letters span x 0-934 of the trim, the ® 935-975. Counting the ®
            at half weight puts the axis at 476.75 vs the image centre 487.5, so nudge (487.5 - 476.75) / 975
            = 1.1% of its width onto the axis the buttons share. */}
        <h1 data-enter className="w-(--logo-w)">
          <img draggable={false}
            src="/assets/koast.studio-logo-hero.png"
            alt="koast.studio"
            width={975}
            height={257}
            fetchPriority="high"
            className="h-auto w-full translate-x-[1.1%]"
          />
        </h1>
        {/* the solid pill is the heaviest thing in the group, so it sits a little above the true
            midpoint between logo ink and icons (41px over it at 390, 44px at desktop, 53px under) to read as centred */}
        <div data-enter className="relative z-20 mt-[41px] sm:mt-[44px]">
          <EnterMenu label={home.enterLabel || 'enter'} />
        </div>
        {/* icons justified flush with the logo's "koast.studio" line (see .home-socials). -mb cancels
            the tap padding under the glyphs, so the visible group (logo ink to glyphs) is what's centred */}
        <div data-enter className="home-socials mt-10 -mb-[13px]">
          <SocialIcons socials={socials} justified />
        </div>
      </div>
    </section>
  )
}
