import type { Beat } from './feed.ts'
import { STARTING_PRICE } from './feed.ts'
import { usePlayer } from './player.tsx'
import Waveform from './Waveform.tsx'

const money = (n: number) => `$${n.toFixed(2)}`

export default function BeatCard({ beat, storeUrl }: { beat: Beat; storeUrl: string }) {
  const { current, playing, progress, toggle, seek } = usePlayer()
  const active = current === beat.id
  const isPlaying = active && playing
  // BeatStars titles read "NAME | Buy 2 Get 1 Free | Artist Type": lead with the name.
  const parts = beat.title.split(/\s+\|\s+/)
  const name = parts[0]
  const sub = parts.length > 1 ? parts[parts.length - 1] : null
  const meta = [beat.bpm ? `${Math.round(beat.bpm)} bpm` : null, beat.key].filter(Boolean)

  return (
    <article className="flex h-full flex-col rounded-[8px] border border-line bg-ink-3 p-3">
      <div className="clean relative aspect-square w-full overflow-hidden rounded-[6px] bg-ink">
        {beat.artwork && <img src={beat.artwork} alt="" width={600} height={600} loading="lazy" className="h-full w-full object-cover" />}
        <button
          type="button"
          onClick={() => toggle(beat.id, beat.preview)}
          aria-label={`${isPlaying ? 'pause' : 'play'} ${beat.title}`}
          aria-pressed={isPlaying}
          className="facade absolute inset-0 grid place-items-center"
        >
          <span className="play-btn" aria-hidden="true">
            {isPlaying ? (
              <svg width="18" height="20" viewBox="0 0 18 20" fill="currentColor">
                <rect x="1" width="5" height="20" />
                <rect x="12" width="5" height="20" />
              </svg>
            ) : (
              <svg width="20" height="22" viewBox="0 0 20 22" fill="currentColor">
                <path d="M2 0 20 11 2 22Z" />
              </svg>
            )}
          </span>
        </button>
      </div>

      <div className="flex flex-1 flex-col px-1 pt-4">
        <h3 className="truncate font-bold tracking-tight text-bone" title={beat.title}>
          {name}
        </h3>
        {sub && <p className="truncate text-[13px] text-dim">{sub}</p>}
        <p className="mt-1 text-[13px] text-mute tabular-nums">{meta.length ? meta.join(' · ') : ' '}</p>
        {beat.tags.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="tags">
            {beat.tags.slice(0, 3).map((t) => (
              <li key={t} className="rounded-[6px] border border-line px-2 py-0.5 text-[11px] text-dim">
                {t}
              </li>
            ))}
          </ul>
        )}
        <div className="mt-4">
          <Waveform
            src={beat.preview}
            title={beat.title}
            peaks={beat.peaks}
            active={active}
            progress={progress}
            onSeek={(r) => seek(beat.id, beat.preview, r)}
          />
        </div>
        <div className="mt-auto flex items-center justify-between gap-3 pt-4">
          <p className="text-[15px] text-bone tabular-nums">
            <span className="text-dim">from </span>
            {money(beat.price ?? STARTING_PRICE)}
          </p>
          <a
            href={beat.url ?? storeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-solid min-h-9 px-4 text-[14px]"
            aria-label={`buy ${beat.title} on beatstars`}
          >
            buy ↗
          </a>
        </div>
      </div>
    </article>
  )
}
