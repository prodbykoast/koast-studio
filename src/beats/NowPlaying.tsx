import { playUrl } from './audio.ts'
import { useEffect, useRef } from 'react'
import { Link, useLocation } from 'react-router-dom'
import Artwork from './Artwork.tsx'
import { priceOf, splitTitle } from './format.ts'
import PlayGlyph from './PlayGlyph.tsx'
import { usePlayer } from './player.tsx'
import Waveform from './Waveform.tsx'
import { useOptionalCart } from '../cart/CartContext.tsx'
import { gsap, MOTION_OK, useGSAP } from '../motion/gsap.ts'

/**
 * Site-wide mini player, pinned to the bottom of every page while a beat is loaded. Cover and
 * title open the beat's page (playback carries on); play/pause and close are always here.
 * Hidden on the playing beat's own page, where the deck is the player.
 * Enters once from the bottom edge (UI tier: 320ms ease-out-quint), respects the home-indicator inset.
 */
export default function NowPlaying({ storeUrl }: { storeUrl: string }) {
  const { beat: loaded, href, playing, progress, looping, toggle, seek, close } = usePlayer()
  const { pathname } = useLocation()
  const beat = loaded && href !== pathname ? loaded : null
  const barRef = useRef<HTMLDivElement>(null)
  const cart = useOptionalCart()

  // reserve room at the page bottom so the bar never covers the last row or the footer
  useEffect(() => {
    const el = barRef.current
    if (!beat || !el) return
    const set = () => document.documentElement.style.setProperty('--player-h', `${el.offsetHeight}px`)
    set()
    const ro = new ResizeObserver(set)
    ro.observe(el)
    return () => {
      ro.disconnect()
      document.documentElement.style.setProperty('--player-h', '0px')
    }
  }, [beat])

  useGSAP(
    () => {
      if (!barRef.current) return
      const mm = gsap.matchMedia()
      mm.add(MOTION_OK, () => {
        gsap.from(barRef.current, { yPercent: 100, duration: 0.32, ease: 'outQuint' })
      })
      return () => mm.revert()
    },
    { dependencies: [!!beat], revertOnUpdate: true },
  )

  if (!beat) return null
  const { name, sub } = splitTitle(beat.title)

  return (
    <div
      ref={barRef}
      role="region"
      aria-label="now playing"
      data-testid="mini-player"
      className="fixed inset-x-0 bottom-0 z-[45] border-t border-line bg-ink/95 backdrop-blur-md"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <div className="gutter grid grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 py-3 md:grid-cols-[44px_minmax(0,16rem)_minmax(0,1fr)_auto] md:gap-x-5">
        {href ? (
          <Link to={href} className="mini-cover facade block size-11" aria-hidden="true" tabIndex={-1}>
            <Artwork src={beat.artwork} className="size-11" />
          </Link>
        ) : (
          <Artwork src={beat.artwork} className="size-11" />
        )}
        <div className="min-w-0">
          {href ? (
            <Link to={href} className="mini-title block truncate text-[0.9375rem] leading-tight font-bold text-bone" data-testid="mini-link">
              {name}
            </Link>
          ) : (
            <p className="truncate text-[0.9375rem] leading-tight font-bold text-bone">{name}</p>
          )}
          {(sub || looping) && (
            <p className="t-small flex min-w-0 items-center gap-1.5 text-dim">
              {looping && <LoopMark />}
              <span className="truncate">{sub}</span>
            </p>
          )}
        </div>
        <div className="col-span-3 row-start-2 md:col-span-1 md:col-start-3 md:row-start-1">
          <Waveform src={playUrl(beat)} title={name} peaks={beat.peaks} active progress={progress} onSeek={(r) => seek(beat, r)} className="h-8 md:h-10" />
        </div>
        <div className="flex items-center gap-2 md:col-start-4">
          <button
            type="button"
            onClick={() => toggle(beat)}
            aria-label={`${playing ? 'pause' : 'play'} ${name}`}
            aria-pressed={playing}
            className="facade grid size-11 place-items-center"
          >
            <span className="play-btn size-11">
              <PlayGlyph playing={playing} size={13} />
            </span>
          </button>
          {cart ? (
            <button type="button" onClick={() => cart.pick(beat)} className="btn-solid min-h-11 px-3.5 text-sm tabular-nums sm:px-4" aria-label={`buy ${name}, from ${priceOf(beat)}, choose a license`} aria-haspopup="dialog">
              <span className="hidden sm:inline">buy · </span>
              {priceOf(beat)}
            </button>
          ) : (
            <a href={beat.url ?? storeUrl} target="_blank" rel="noopener noreferrer" className="btn-solid min-h-11 px-3.5 text-sm tabular-nums sm:px-4" aria-label={`buy ${name}, from ${priceOf(beat)}, on beatstars`}>
              <span className="hidden sm:inline">buy · </span>
              {priceOf(beat)}
            </a>
          )}
          <button type="button" onClick={close} aria-label="close player" className="mini-close grid size-11 place-items-center text-mute" data-testid="mini-close">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true">
              <path d="M2 2l10 10M12 2L2 12" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  )
}

function LoopMark() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" aria-label="looping" role="img" className="shrink-0 text-bone">
      <path d="M17 2l3 3-3 3" />
      <path d="M4 11V9a4 4 0 0 1 4-4h12" />
      <path d="M7 22l-3-3 3-3" />
      <path d="M20 13v2a4 4 0 0 1-4 4H4" />
    </svg>
  )
}
