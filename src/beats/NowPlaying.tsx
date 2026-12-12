import { playUrl } from './audio.ts'
import { useEffect, useRef } from 'react'
import Artwork from './Artwork.tsx'
import { priceOf, splitTitle } from './format.ts'
import PlayGlyph from './PlayGlyph.tsx'
import { usePlayer } from './player.tsx'
import Waveform from './Waveform.tsx'
import { useOptionalCart } from '../cart/CartContext.tsx'
import { gsap, MOTION_OK, useGSAP } from '../motion/gsap.ts'

/**
 * Pinned now-playing bar: the big waveform scrubber lives here, so phone rows stay compact.
 * Enters once from the bottom edge (UI tier: 320ms ease-out-quint), respects the home-indicator inset.
 */
export default function NowPlaying({ storeUrl }: { storeUrl: string }) {
  const { beat, playing, progress, toggle, seek } = usePlayer()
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
      className="fixed inset-x-0 bottom-0 z-[45] border-t border-line bg-ink/95 backdrop-blur-md"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <div className="gutter grid grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 py-3 md:grid-cols-[44px_minmax(0,16rem)_minmax(0,1fr)_auto] md:gap-x-5">
        <Artwork src={beat.artwork} className="size-11" />
        <div className="min-w-0">
          <p className="truncate text-[0.9375rem] leading-tight font-bold text-bone">{name}</p>
          {sub && <p className="t-small truncate text-dim">{sub}</p>}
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
            <button type="button" onClick={() => cart.pick(beat)} className="btn-solid min-h-11 px-4 text-sm tabular-nums" aria-label={`buy ${name}, from ${priceOf(beat)}, choose a license`} aria-haspopup="dialog">
              buy · {priceOf(beat)}
            </button>
          ) : (
            <a href={beat.url ?? storeUrl} target="_blank" rel="noopener noreferrer" className="btn-solid min-h-11 px-4 text-sm tabular-nums" aria-label={`buy ${name}, from ${priceOf(beat)}, on beatstars`}>
              buy · {priceOf(beat)}
            </a>
          )}
        </div>
      </div>
    </div>
  )
}
