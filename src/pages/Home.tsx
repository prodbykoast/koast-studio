import { Link } from 'react-router-dom'
import NavLinks from '../components/NavLinks.tsx'
import { usePageTitle } from '../usePageTitle.ts'

export default function Home() {
  usePageTitle()

  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden bg-ink">
      {/* <!-- VIDEO HERE: drop the hero video file into public/assets/koast-hero-video.mp4 --> */}
      <video
        className="absolute inset-0 h-full w-full bg-ink object-cover"
        src="/assets/koast-hero-video.mp4"
        autoPlay
        muted
        loop
        playsInline
        preload="auto"
        aria-hidden="true"
      />
      <div className="absolute inset-0 bg-ink/55" aria-hidden="true" />

      <main className="relative z-10 flex flex-1 flex-col items-center justify-center px-5 text-center">
        <h1 className="text-[clamp(2.75rem,13vw,9rem)] leading-none font-medium tracking-tighter lowercase">
          koast.studio
        </h1>
        <Link
          to="/beats"
          className="mt-10 inline-flex items-center justify-center border border-paper/80 px-10 py-3 text-sm tracking-[0.2em] lowercase transition-colors duration-300 hover:bg-paper hover:text-ink"
        >
          enter
        </Link>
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
