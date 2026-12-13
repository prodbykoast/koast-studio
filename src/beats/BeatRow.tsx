import { playUrl } from './audio.ts'
import { Link } from 'react-router-dom'
import Artwork from './Artwork.tsx'
import type { Beat } from './feed.ts'
import { priceOf, splitTitle } from './format.ts'
import PlayGlyph from './PlayGlyph.tsx'
import { usePlayer } from './player.tsx'
import Waveform from './Waveform.tsx'
import { useOptionalCart } from '../cart/CartContext.tsx'

/**
 * One beat as a track-list row (Operate mode: scan, preview, buy).
 * phone:   [cover+play] [name / type / bpm · key] [price button]
 * desktop: [cover+play] [name / type] [bpm] [key] [tags] [waveform] [price button]
 */
type Props = { beat: Beat; index: number; href?: string; storeUrl: string; activeTags: string[]; onTag: (tag: string) => void }

export default function BeatRow({ beat, index, href, storeUrl, activeTags, onTag }: Props) {
  const { current, playing, progress, toggle, seek } = usePlayer()
  const active = current === beat.id
  const isPlaying = active && playing
  const { name, sub } = splitTitle(beat.title)
  const bpm = beat.bpm ? `${Math.round(beat.bpm)} bpm` : null
  const price = priceOf(beat)
  const cart = useOptionalCart()
  // price pills are always filled (cream, dark text); press inverts per the motion system
  const buyClass = 'btn-solid relative z-[38] min-h-11 px-3.5 text-sm tabular-nums'

  return (
    <div
      data-active={active || undefined}
      data-playing={isPlaying || undefined}
      className="beat-row relative grid grid-cols-[56px_minmax(0,1fr)_auto] items-center gap-x-3 border-b border-line py-3 sm:grid-cols-[64px_minmax(0,1fr)_auto] sm:gap-x-4 lg:grid-cols-[28px_56px_minmax(0,2.4fr)_64px_84px_minmax(0,1.4fr)_minmax(0,2fr)_auto] lg:gap-x-5"
    >
      <span className="hidden text-sm text-dim tabular-nums lg:block">{String(index + 1).padStart(2, '0')}</span>

      {href ? (
        // cover is part of the card link (below); only the disc plays
        <div className="facade group relative block aspect-square w-full">
          <Artwork src={beat.artwork} className="h-full w-full" />
          <span className={`clean pointer-events-none absolute inset-0 rounded-[6px] transition-colors duration-200 ease-hover ${active ? 'bg-ink/45' : 'bg-ink/20'}`} />
          <button
            type="button"
            onClick={() => toggle(beat, href)}
            aria-label={`${isPlaying ? 'pause' : 'play'} ${name}`}
            aria-pressed={isPlaying}
            className="row-play absolute top-1/2 left-1/2 z-[38] grid h-11 w-11 -translate-x-1/2 -translate-y-1/2 place-items-center"
          >
            <span className="play-btn play-btn--sm">
              <PlayGlyph playing={isPlaying} size={11} />
            </span>
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => toggle(beat, href)}
          aria-label={`${isPlaying ? 'pause' : 'play'} ${name}`}
          aria-pressed={isPlaying}
          className="facade group relative block aspect-square w-full"
        >
          <Artwork src={beat.artwork} className="h-full w-full" />
          <span
            className={`clean absolute inset-0 grid place-items-center rounded-[6px] transition-colors duration-200 ease-hover ${active ? 'bg-ink/45' : 'bg-ink/20'}`}
          >
            <span className="play-btn play-btn--sm">
              <PlayGlyph playing={isPlaying} size={11} />
            </span>
          </span>
        </button>
      )}

      <div className="min-w-0">
        <p className="truncate text-base leading-tight font-bold tracking-[-0.01em] text-bone" title={beat.title}>
          {/* the card opens the beat's own page (the link stretches over the row); play, tags,
              the waveform and buy sit above it and stay right here */}
          {href ? (
            <Link to={href} className="beat-link card-link" data-testid="card-link">
              {name}
            </Link>
          ) : (
            name
          )}
        </p>
        {sub && <p className="t-small mt-0.5 truncate text-dim">{sub}</p>}
        <p className="t-small mt-0.5 text-mute tabular-nums lg:hidden">
          {[bpm, beat.key].filter(Boolean).join(' · ') || ' '}
        </p>
        {beat.tags.length > 0 && (
          <ul className="chip-group relative z-[38] mt-2 flex w-fit max-w-full gap-1.5 overflow-hidden lg:hidden" aria-label={`tags for ${name}`}>
            {beat.tags.slice(0, 2).map((t) => (
              <li key={t} className="min-w-0 shrink">
                <TagButton tag={t} on={activeTags.includes(t)} onTag={onTag} />
              </li>
            ))}
          </ul>
        )}
      </div>

      <span className="t-small hidden text-mute tabular-nums lg:block">{bpm ?? ''}</span>
      <span className="t-small hidden text-mute lg:block">{beat.key ?? ''}</span>
      <ul className="chip-group relative z-[38] hidden min-w-0 flex-wrap gap-1.5 lg:flex" aria-label={`tags for ${name}`}>
        {beat.tags.slice(0, 2).map((t) => (
          <li key={t} className="min-w-0">
            <TagButton tag={t} on={activeTags.includes(t)} onTag={onTag} />
          </li>
        ))}
      </ul>
      <div className="relative z-[38] hidden lg:block">
        <Waveform src={playUrl(beat)} title={name} peaks={beat.peaks} active={active} progress={progress} onSeek={(r) => seek(beat, r, href)} className="h-9" />
      </div>

      {cart ? (
        // opens this beat's live license picker (add to cart); falls back to BeatStars inside it
        <button type="button" onClick={() => cart.pick(beat)} className={buyClass} aria-label={`buy ${name}, from ${price}, choose a license`} aria-haspopup="dialog">
          <span className="hidden text-dim sm:inline">from</span>
          {price}
        </button>
      ) : (
        <a href={beat.url ?? storeUrl} target="_blank" rel="noopener noreferrer" className={buyClass} aria-label={`buy ${name}, from ${price}, on beatstars`}>
          <span className="hidden text-dim sm:inline">from</span>
          {price}
        </a>
      )}
    </div>
  )
}

/** Tag chip: tap to filter the list to that tag (tap again to drop it). */
function TagButton({ tag, on, onTag }: { tag: string; on: boolean; onTag: (t: string) => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => onTag(tag)}
      title={on ? `remove ${tag} filter` : `show only ${tag}`}
      className="chip inline-flex min-h-8 max-w-full items-center rounded-full border px-2 text-xs lowercase"
    >
      <span className="truncate">{tag}</span>
    </button>
  )
}
