import { useId, useState } from 'react'
import PageHead from '../components/PageHead.tsx'
import { KITS, PLACEMENT_VIDEOS, type Kit } from '../content/sounds.ts'
import { PlayDisc, VideoFrame } from '../components/InlineVideo.tsx'
import { usePageTitle } from '../usePageTitle.ts'

/*
 * /sounds, modelled on the MAKE WAVS pack-shop pattern (both packs featured: big cover, type label,
 * huge lowercase name, description, contents, full-width buy button; then sounds heard on) in koast ink / bone. Copy is verbatim from content/sounds.ts; only labels are derived.
 * No kit preview players: there is no kit preview audio, so none is faked. The only players are the
 * verified YouTube videos on the "sounds heard on" rows. No cart: the
 * BeatStars cart could not be verified, so every kit links to its own BeatStars page.
 */

type Kind = 'drum kits' | 'multi-kits'
const kindOf = (k: Kit): Kind => (/multi/i.test(k.title) ? 'multi-kits' : 'drum kits')
const nameOf = (k: Kit) => k.title.replace(/\s*[[(].*$/, '').toLowerCase()
const priceOf = (k: Kit) => (/free/i.test(k.tag) ? 'free' : (k.cta.match(/\$\d+(?:\.\d{2})?/)?.[0] ?? ''))
const countOf = (k: Kit) => k.total.match(/^\d+\+?/)?.[0] ?? ''

export default function Sounds() {
  usePageTitle('sounds')
  const heardOn = KITS.flatMap((k) =>
    k.placements.map((p) => {
      const [artist, track] = p.split(' - ')
      return { artist, track: track ?? p, kit: k, video: PLACEMENT_VIDEOS[p] }
    }),
  )

  return (
    <div className="gutter page page--tight">
      <PageHead title="sounds." aside={<p className="t-label md:text-right">drum kits · instant download</p>} />

      {/* both packs featured, one block each */}
      <div className="grid gap-y-[clamp(40px,2rem+2.5vw,80px)]">
        {KITS.map((kit, i) => (
          <FeaturedKit key={kit.title} kit={kit} n={i + 1} />
        ))}
      </div>

      {/* sounds heard on: real records made with these kits. kit cover + name on every row, a player where a verified video exists */}
      {heardOn.length > 0 && (
        <section aria-labelledby="heard-title" className="heard">
          <h2 id="heard-title" className="t-label">
            sounds heard on
          </h2>
          <ul data-reveal className="mt-4 grid border-t border-line md:grid-cols-2 md:gap-x-10">
            {heardOn.map((h) => (
              <HeardRow key={`${h.artist}-${h.track}`} {...h} />
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

/* One featured pack, MAKE WAVS pattern. phone: cover beside label / name / price, the copy, contents and
   a full-width button below. md+: big cover left, everything else right. */
function FeaturedKit({ kit, n }: { kit: Kit; n: number }) {
  const price = priceOf(kit)
  const free = price === 'free'
  const titleId = useId()
  return (
    <section aria-labelledby={titleId} data-reveal className="feat-kit grid grid-cols-[minmax(0,44%)_minmax(0,1fr)] items-end gap-x-4 gap-y-5 border-t border-line pt-5 sm:gap-x-6 md:grid-cols-12 md:items-start md:gap-x-10 md:pt-8">
      <a href={kit.href} target="_blank" rel="noopener noreferrer" aria-label={kit.cta} className="block md:col-span-5 md:row-span-2">
        <span className="frame clean block aspect-square w-full">
          <KitCover kit={kit} lazy />
        </span>
      </a>
      <div className="min-w-0 md:col-span-7">
        <p className="t-label">
          {String(n).padStart(2, '0')} · {kindOf(kit).replace(/s$/, '')}
        </p>
        <h2 id={titleId} className="kit-display kit-display--feat mt-2 md:mt-3">
          {nameOf(kit)}
        </h2>
        <p className="mt-2 font-bold tabular-nums md:mt-3 md:text-lg">
          {free ? 'free' : price}
          <span className="t-small ml-2 font-normal text-mute">{countOf(kit)} sounds</span>
        </p>
      </div>
      <div className="col-span-2 min-w-0 md:col-span-7 md:col-start-6">
        <div className="kit-copy text-mute" style={{ maxWidth: 'var(--measure)' }}>
          {kit.description.map((p) => (
            <p key={p.slice(0, 24)}>{p}</p>
          ))}
        </div>
        <ul className="t-small mt-5 grid gap-y-1 border-t border-line pt-4 text-bone" aria-label={`${nameOf(kit)} contents`}>
          {kit.contents.map((c) => (
            <li key={c}>{c}</li>
          ))}
          <li className="pt-1 text-mute">{kit.total}</li>
        </ul>
        <a href={kit.href} target="_blank" rel="noopener noreferrer" aria-label={kit.cta} className={`${free ? 'btn-line' : 'btn-solid'} mt-6 w-full justify-center`}>
          {free ? 'download free' : `buy now · ${price}`} ↗
        </a>
      </div>
    </section>
  )
}

/* Kit artwork. A dropped request (flaky mobile data) retries once with a cache-busting URL; if that
   fails too, the frame stays a clean ink tile instead of the browser's broken-image icon. */
function KitCover({ kit, lazy }: { kit: Kit; lazy?: boolean }) {
  const [tries, setTries] = useState(0)
  if (tries > 1) return <span aria-hidden="true" className="block h-full w-full bg-ink-3" data-cover-failed />
  return (
    <img
      src={tries ? `${kit.cover}?r=1` : kit.cover}
      alt=""
      width={kit.coverPx}
      height={kit.coverPx}
      loading={lazy ? 'lazy' : undefined}
      decoding="async"
      onError={() => setTries((t) => t + 1)}
      className="h-full w-full object-cover"
    />
  )
}

function HeardRow({ artist, track, kit, video }: { artist: string; track: string; kit: Kit; video?: string }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <li className="border-b border-line py-4">
      <div className="grid grid-cols-[48px_minmax(0,1fr)_auto] items-center gap-x-4 sm:grid-cols-[56px_minmax(0,1fr)_auto]">
        <span className="frame clean block size-12 sm:size-14">
          <KitCover kit={kit} lazy />
        </span>
        <div className="min-w-0">
          <p className="t-label truncate">{nameOf(kit)} sounds</p>
          <p className="mt-1 text-lg leading-tight font-extrabold tracking-[-0.02em]">{track}</p>
          <p className="t-small truncate text-mute">{artist}</p>
        </div>
        {video ? <PlayDisc open={open} label={`${artist} - ${track}`} onClick={() => setOpen((v) => !v)} controls={id} /> : <span aria-hidden="true" className="size-11" />}
      </div>
      {video && open && (
        <div className="mt-4">
          <VideoFrame id={id} videoId={video} title={`${artist} - ${track}`} />
        </div>
      )}
    </li>
  )
}
