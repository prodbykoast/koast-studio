import { useId, useState } from 'react'
import PageHead from '../components/PageHead.tsx'
import { KITS, PLACEMENT_VIDEOS, type Kit } from '../content/sounds.ts'
import { PlayDisc, VideoFrame } from '../components/InlineVideo.tsx'
import { usePageTitle } from '../usePageTitle.ts'

/*
 * /sounds, modelled on the pack-shop pattern (featured pack, browse tiles, the collection,
 * heard on) in koast ink / bone. Copy is verbatim from content/sounds.ts; only labels are derived.
 * No kit preview players: there is no kit preview audio, so none is faked. The only players are the
 * verified YouTube videos on the "sounds heard on" rows. No cart: the
 * BeatStars cart could not be verified, so every kit links to its own BeatStars page.
 */

type Kind = 'drum kits' | 'multi-kits'
const kindOf = (k: Kit): Kind => (/multi/i.test(k.title) ? 'multi-kits' : 'drum kits')
const nameOf = (k: Kit) => k.title.replace(/\s*[[(].*$/, '').toLowerCase()
const priceOf = (k: Kit) => (/free/i.test(k.tag) ? 'free' : (k.cta.match(/\$\d+(?:\.\d{2})?/)?.[0] ?? ''))
const countOf = (k: Kit) => k.total.match(/^\d+\+?/)?.[0] ?? ''
const KINDS: Kind[] = ['drum kits', 'multi-kits']

export default function Sounds() {
  usePageTitle('sounds')
  const [kind, setKind] = useState<Kind | 'all'>('all')
  const featured = KITS.find((k) => kindOf(k) === 'multi-kits') ?? KITS[0]
  const shown = kind === 'all' ? KITS : KITS.filter((k) => kindOf(k) === kind)
  const heardOn = KITS.flatMap((k) =>
    k.placements.map((p) => {
      const [artist, track] = p.split(' - ')
      return { artist, track: track ?? p, kit: k, video: PLACEMENT_VIDEOS[p] }
    }),
  )

  const browse = (k: Kind) => {
    setKind(k)
    document.getElementById('collection')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })
  }

  return (
    <div className="gutter page page--tight">
      <PageHead title="sounds." aside={<p className="t-label md:text-right">drum kits · instant download</p>} />

      {/* featured pack: compact card. phone: small cover beside the name, details below.
          desktop: cover | name + description | contents + button, all in one band. */}
      <section
        aria-labelledby="featured-title"
        data-reveal
        className="grid grid-cols-[104px_minmax(0,1fr)] items-center gap-x-4 gap-y-5 border-t border-line pt-6 sm:grid-cols-[148px_minmax(0,1fr)] sm:gap-x-6 md:grid-cols-12 md:items-stretch md:gap-x-8 md:pt-8"
      >
        {/* same markup as the collection thumbs that do load on iPhone: a plain frame + a lazy,
            async-decoded img (no aria-hidden link wrapper, no eager decode inside the reveal). */}
        <span className="frame clean block aspect-square w-full md:col-span-3">
          <KitCover kit={featured} lazy />
        </span>
        <div className="min-w-0 md:col-span-5 md:flex md:flex-col md:justify-center">
          <p className="t-label">featured · {kindOf(featured).replace(/s$/, '')}</p>
          <h2 id="featured-title" className="kit-display kit-display--compact mt-2">
            {nameOf(featured)}
          </h2>
          {/* the full description, verbatim (both paragraphs: his own words first, then the contents line) */}
          <div className="kit-copy mt-4 hidden text-mute md:block" style={{ maxWidth: 'var(--measure)' }}>
            {featured.description.map((p) => (
              <p key={p.slice(0, 24)}>{p}</p>
            ))}
          </div>
        </div>
        <div className="kit-copy col-span-2 -mt-1 text-mute md:hidden">
          {featured.description.map((p) => (
            <p key={p.slice(0, 24)}>{p}</p>
          ))}
        </div>
        <div className="col-span-2 flex flex-col md:col-span-4 md:justify-center">
          <ul className="t-small grid gap-y-1 border-t border-line pt-4 text-bone" aria-label="contents">
            {featured.contents.map((c) => (
              <li key={c}>{c}</li>
            ))}
            <li className="pt-1 text-mute">{featured.total}</li>
          </ul>
          <a href={featured.href} target="_blank" rel="noopener noreferrer" className="btn-line mt-5 w-full justify-center normal-case">
            {featured.cta} ↗
          </a>
        </div>
      </section>

      {/* browse tiles */}
      <section aria-label="browse" className="section">
        <ul data-reveal className="grid grid-cols-2 gap-2 sm:gap-3">
          {KINDS.map((k, i) => {
            const n = KITS.filter((x) => kindOf(x) === k).length
            return (
              <li key={k}>
                <button type="button" onClick={() => browse(k)} className={`tile ${i === 0 ? 'tile--bone' : 'tile--ink'}`} aria-label={`browse ${k}, ${n}`}>
                  <span className="t-label tile-meta">{String(n).padStart(2, '0')}</span>
                  <span aria-hidden="true" className="tile-arrow">
                    ↘
                  </span>
                  <span className="tile-name">{k}</span>
                </button>
              </li>
            )
          })}
        </ul>
      </section>

      {/* the collection */}
      <section id="collection" aria-labelledby="collection-title" className="section scroll-mt-24">
        <p className="t-label">free + paid · instant download</p>
        <h2 id="collection-title" className="t-headline mt-3">
          the collection.
        </h2>
        <div role="group" aria-label="filter kits" className="mt-6 flex flex-wrap gap-2">
          {(['all', ...KINDS] as const).map((k) => {
            const n = k === 'all' ? KITS.length : KITS.filter((x) => kindOf(x) === k).length
            return (
              <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className="chip inline-flex min-h-10 items-center gap-2 rounded-[6px] border px-3.5 text-sm lowercase">
                {k}
                <span className="chip-n tabular-nums">{n}</span>
              </button>
            )
          })}
        </div>
        <ul className="mt-6 border-t border-line" aria-live="polite">
          {shown.map((kit) => (
            <KitRow key={kit.title} kit={kit} />
          ))}
        </ul>
      </section>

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

/* One compact row: thumb, name + type, price, get. Full verbatim copy sits behind "details". */
function KitRow({ kit }: { kit: Kit }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const price = priceOf(kit)
  return (
    <li className="border-b border-line">
      <div className="grid grid-cols-[56px_minmax(0,1fr)_auto] items-center gap-x-4 py-4 sm:grid-cols-[72px_minmax(0,1fr)_auto_auto] sm:gap-x-6">
        <span className="frame clean block size-14 sm:size-[72px]">
          <KitCover kit={kit} lazy />
        </span>
        <div className="min-w-0">
          <p className="truncate text-lg leading-tight font-extrabold tracking-[-0.02em] lowercase">{nameOf(kit)}</p>
          <p className="t-small mt-1 text-mute lowercase">
            {kindOf(kit).replace(/s$/, '')} · {countOf(kit)} sounds
          </p>
          <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)} className="t-small mt-1 inline-flex min-h-8 items-center gap-1.5 text-dim lowercase hover:text-bone">
            details
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" className={`transition-transform duration-200 ease-hover ${open ? 'rotate-180' : ''}`}>
              <path d="M1.5 3.5 5 7l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
            </svg>
          </button>
        </div>
        <span className="hidden text-right font-bold tabular-nums sm:block">{price}</span>
        <a href={kit.href} target="_blank" rel="noopener noreferrer" className={`${price === 'free' ? 'btn-line' : 'btn-solid'} min-h-11 px-4 text-sm`} aria-label={kit.cta}>
          <span className="sm:hidden">{price === 'free' ? 'free' : price}</span>
          <span className="hidden sm:inline">{price === 'free' ? 'download' : 'buy'}</span>
          <span aria-hidden="true">↗</span>
        </a>
      </div>
      {open && (
        <div id={id} className="kit-details grid gap-6 pb-6 sm:grid-cols-12 sm:pl-[96px]">
          <div className="space-y-3 text-mute sm:col-span-7">
            {kit.description.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </div>
          <div className="t-small sm:col-span-5">
            <p className="t-label">Contents:</p>
            <div className="mt-2 space-y-1 text-bone">
              {kit.contents.map((c) => (
                <p key={c}>{c}</p>
              ))}
              <p className="pt-1 text-mute">{kit.total}</p>
            </div>
            {kit.placements.length > 0 && (
              <>
                <p className="t-label mt-5">used on</p>
                <ul className="mt-2 space-y-1 text-bone">
                  {kit.placements.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </div>
      )}
    </li>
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
          <p className="mt-1 truncate text-lg leading-tight font-extrabold tracking-[-0.02em]">{track}</p>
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
