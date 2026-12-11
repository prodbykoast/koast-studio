import Artwork from './Artwork.tsx'
import type { Beat } from './feed.ts'
import { priceOf, splitTitle } from './format.ts'
import PlayGlyph from './PlayGlyph.tsx'
import { usePlayer } from './player.tsx'
import Waveform from './Waveform.tsx'

/**
 * One beat as a track-list row (Operate mode: scan, preview, buy).
 * phone:   [cover+play] [name / type / bpm · key] [price button]
 * desktop: [cover+play] [name / type] [bpm] [key] [tags] [waveform] [price button]
 */
export default function BeatRow({ beat, index, storeUrl }: { beat: Beat; index: number; storeUrl: string }) {
  const { current, playing, progress, toggle, seek } = usePlayer()
  const active = current === beat.id
  const isPlaying = active && playing
  const { name, sub } = splitTitle(beat.title)
  const bpm = beat.bpm ? `${Math.round(beat.bpm)} bpm` : null
  const price = priceOf(beat)

  return (
    <div
      data-active={active || undefined}
      className="beat-row grid grid-cols-[56px_minmax(0,1fr)_auto] items-center gap-x-3 border-b border-line py-3 sm:grid-cols-[64px_minmax(0,1fr)_auto] sm:gap-x-4 lg:grid-cols-[28px_56px_minmax(0,2.4fr)_64px_84px_minmax(0,1.4fr)_minmax(0,2fr)_auto] lg:gap-x-5"
    >
      <span className="hidden text-sm text-dim tabular-nums lg:block">{String(index + 1).padStart(2, '0')}</span>

      <button
        type="button"
        onClick={() => toggle(beat)}
        aria-label={`${isPlaying ? 'pause' : 'play'} ${name}`}
        aria-pressed={isPlaying}
        className="facade group relative block aspect-square w-full"
      >
        <Artwork src={beat.artwork} className="h-full w-full" />
        <span
          className={`clean absolute inset-0 grid place-items-center rounded-[6px] transition-colors duration-200 ease-hover ${active ? 'bg-ink/45' : 'bg-ink/20'}`}
        >
          <span className="play-btn play-btn--sm">
            <PlayGlyph playing={isPlaying} size={12} />
          </span>
        </span>
      </button>

      <div className="min-w-0">
        <p className="truncate text-base leading-tight font-bold tracking-[-0.01em] text-bone" title={beat.title}>
          {name}
        </p>
        {sub && <p className="t-small mt-0.5 truncate text-dim">{sub}</p>}
        <p className="t-small mt-0.5 text-mute tabular-nums lg:hidden">
          {[bpm, beat.key].filter(Boolean).join(' · ') || ' '}
        </p>
      </div>

      <span className="t-small hidden text-mute tabular-nums lg:block">{bpm ?? '—'}</span>
      <span className="t-small hidden text-mute lg:block">{beat.key ?? '—'}</span>
      <ul className="hidden min-w-0 gap-1.5 overflow-hidden lg:flex" aria-label="tags">
        {beat.tags.slice(0, 2).map((t) => (
          <li key={t} className="truncate rounded-[6px] border border-line px-2 py-0.5 text-xs text-dim">
            {t}
          </li>
        ))}
      </ul>
      <div className="hidden lg:block">
        <Waveform src={beat.preview} title={name} peaks={beat.peaks} active={active} progress={progress} onSeek={(r) => seek(beat, r)} className="h-9" />
      </div>

      <a
        href={beat.url ?? storeUrl}
        target="_blank"
        rel="noopener noreferrer"
        className={active ? 'btn-solid min-h-11 px-3.5 text-sm tabular-nums' : 'btn-line tabular-nums'}
        aria-label={`buy ${name}, from ${price}, on beatstars`}
      >
        <span className="hidden text-dim sm:inline">from</span>
        {price}
      </a>
    </div>
  )
}
