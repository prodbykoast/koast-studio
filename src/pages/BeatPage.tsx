import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import WriteStudio from '../beats/loop/WriteStudio.tsx'
import BeatRow from '../beats/BeatRow.tsx'
import { beatPath, findBySlug, related, slugMap, typeLabel } from '../beats/catalog.ts'
import type { Beat } from '../beats/feed.ts'
import { cleanBeat, EMPTY, toParams } from '../beats/filters.ts'
import { priceOf, splitTitle } from '../beats/format.ts'
import NowPlaying from '../beats/NowPlaying.tsx'
import PlayGlyph from '../beats/PlayGlyph.tsx'
import { BeatPlayerProvider, usePlayer } from '../beats/player.tsx'
import { useCatalog } from '../beats/useCatalog.ts'
import Waveform from '../beats/Waveform.tsx'
import { useCart } from '../cart/CartContext.tsx'
import { useContent } from '../content/ContentContext.tsx'
import { beatstarsUrl } from '../content/defaults.ts'
import { gsap, ScrollTrigger, useGSAP } from '../motion/gsap.ts'
import { revealBatch } from '../motion/useReveal.ts'
import { beatMeta, PAGES } from '../seo.ts'
import { usePageMeta } from '../usePageMeta.ts'
import NotFound from './NotFound.tsx'

const tagHref = (t: string) => `/beats?${toParams({ ...EMPTY, tag: [t] })}`

/** Beat data the server (functions/beats/[slug].ts) or the prerendered page put in <head>. */
function embedded(slug: string): Beat | null {
  try {
    const el = document.getElementById('koast-beat')
    const data = el ? (JSON.parse(el.textContent ?? 'null') as { slug?: string; beat?: Beat } | null) : null
    return data?.slug === slug && data.beat?.id ? cleanBeat(data.beat) : null
  } catch {
    return null
  }
}

/* /beats/:slug, one page per beat, built from the same feed as the grid */
export default function BeatPage() {
  const { slug = '' } = useParams()
  const { beats: beatsContent } = useContent()
  const storeUrl = beatstarsUrl(beatsContent.storeId)
  const { setStoreUrl } = useCart()
  useEffect(() => setStoreUrl(storeUrl), [storeUrl, setStoreUrl])

  const cat = useCatalog()
  const all = useMemo(() => (cat.status === 'ready' ? cat.catalog.beats : []), [cat])
  const first = useMemo(() => embedded(slug), [slug])
  const beat = useMemo(() => findBySlug(all, slug) ?? first, [all, slug, first])
  const slugs = useMemo(() => slugMap(all), [all])
  const more = useMemo(() => (beat && all.length ? related(beat, all, 5) : []), [beat, all])

  usePageMeta(beat ? beatMeta(beat, slug) : cat.status === 'loading' ? null : PAGES.notFound)

  // content can land after the route's own reveals ran: reveal it here once it exists
  const rootRef = useRef<HTMLDivElement>(null)
  useGSAP(
    () => {
      if (!beat) return
      const items = gsap.utils.toArray<HTMLElement>('.beat-reveal')
      const mm = revealBatch(items, { y: 12 })
      ScrollTrigger.refresh()
      return () => mm.revert()
    },
    { scope: rootRef, dependencies: [beat?.id, more.length], revertOnUpdate: true },
  )

  if (!beat) {
    if (cat.status === 'loading') return <div className="gutter page" aria-busy="true" data-testid="beat-loading" />
    return <NotFound />
  }

  return (
    <BeatPlayerProvider>
      <div ref={rootRef} className="gutter page page--tight">
        <nav aria-label="breadcrumb" className="pt-[var(--space-head-bottom)] pb-5">
          <Link to="/beats" className="link-quiet t-small text-mute lowercase">
            ← beats
          </Link>
        </nav>

        <BeatHero beat={beat} />

        <WriteStudio key={beat.id} beat={beat} />

        {more.length > 0 && (
          <section aria-labelledby="more-title" className="section">
            <h2 id="more-title" className="beat-reveal t-label">
              more like this
            </h2>
            <RelatedList beats={more} slugs={slugs} storeUrl={storeUrl} />
          </section>
        )}
      </div>
      <NowPlaying storeUrl={storeUrl} />
    </BeatPlayerProvider>
  )
}

/* Same pattern as a kit page: phone: cover beside label / name / price, then the player, buy and
   tags full width. md+: big cover left, everything else right. */
function BeatHero({ beat }: { beat: Beat }) {
  const { current, playing, progress, toggle, seek } = usePlayer()
  const cart = useCart()
  const titleId = useId()
  const { name } = splitTitle(beat.title)
  const type = typeLabel(beat)
  const active = current === beat.id
  const isPlaying = active && playing
  const price = priceOf(beat)
  const facts = [beat.bpm ? `${Math.round(beat.bpm)} bpm` : null, beat.key].filter(Boolean).join(' · ')

  return (
    <section
      aria-labelledby={titleId}
      data-active={active || undefined}
      data-playing={isPlaying || undefined}
      className="beat-reveal feat-kit grid grid-cols-[minmax(0,44%)_minmax(0,1fr)] items-end gap-x-4 gap-y-5 border-t border-line pt-5 sm:gap-x-6 md:grid-cols-12 md:items-start md:gap-x-10 md:pt-8"
    >
      <button
        type="button"
        onClick={() => toggle(beat)}
        aria-label={`${isPlaying ? 'pause' : 'play'} ${name}`}
        aria-pressed={isPlaying}
        className="facade group relative block md:col-span-5 md:row-span-2"
      >
        <span className="frame clean block aspect-square w-full">
          <Cover src={beat.artwork} alt={`${name} cover art`} />
        </span>
        <span className={`clean absolute inset-0 grid place-items-center rounded-[var(--radius-panel)] transition-colors duration-200 ease-hover ${active ? 'bg-ink/45' : 'bg-ink/20'}`}>
          <span className="play-btn">
            <PlayGlyph playing={isPlaying} size={16} />
          </span>
        </span>
      </button>

      <div className="min-w-0 md:col-span-7">
        <p className="t-label">{facts || 'beat'}</p>
        <h1 id={titleId} className="beat-display mt-2 md:mt-3">
          {name}
        </h1>
        {type && <p className="t-small mt-2 text-mute md:mt-3 md:text-base">{type}</p>}
        <p className="mt-2 font-bold tabular-nums md:mt-3 md:text-lg">
          <span className="t-small mr-1.5 font-normal text-mute">from</span>
          {price}
        </p>
      </div>

      <div className="col-span-2 min-w-0 md:col-span-7 md:col-start-6">
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 border-t border-line pt-4">
          <button type="button" onClick={() => toggle(beat)} className="btn-line min-w-28" aria-pressed={isPlaying} aria-label={`${isPlaying ? 'pause' : 'play'} ${name} preview`}>
            <PlayGlyph playing={isPlaying} size={10} />
            {isPlaying ? 'pause' : 'preview'}
          </button>
          <Waveform src={beat.preview} title={name} peaks={beat.peaks} active={active} progress={progress} onSeek={(r) => seek(beat, r)} className="h-11" />
        </div>

        <button
          type="button"
          onClick={() => cart.pick(beat)}
          className="btn-solid mt-5 w-full justify-center tabular-nums"
          aria-haspopup="dialog"
          aria-label={`buy ${name}, from ${price}, choose a license`}
        >
          buy · from {price}
        </button>

        {beat.tags.length > 0 && (
          <ul className="chip-group mt-5 flex flex-wrap gap-1.5" aria-label={`tags for ${name}`}>
            {beat.tags.map((t) => (
              <li key={t} className="min-w-0">
                <Link to={tagHref(t)} className="chip inline-flex min-h-8 max-w-full items-center rounded-full border px-2.5 text-xs lowercase" title={`more ${t} beats`}>
                  <span className="truncate">{t}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}

function RelatedList({ beats, slugs, storeUrl }: { beats: Beat[]; slugs: Map<string, string>; storeUrl: string }) {
  const navigate = useNavigate()
  return (
    <ol className="mt-4 border-t border-line" aria-label="related beats" data-testid="related-beats">
      {beats.map((b, i) => (
        <li key={b.id} className="beat-reveal">
          <BeatRow beat={b} index={i} href={beatPath(slugs.get(b.id) ?? '')} storeUrl={storeUrl} activeTags={[]} onTag={(t) => navigate(tagHref(t))} />
        </li>
      ))}
    </ol>
  )
}

/* Beat cover in the page frame. A failed image leaves the ink tile, never a broken-image icon. */
function Cover({ src, alt }: { src: string; alt: string }) {
  const [failed, setFailed] = useState(false)
  if (!src || failed) return <span aria-hidden="true" className="block h-full w-full bg-ink-3" />
  return <img draggable={false} src={src} alt={alt} width={500} height={500} decoding="async" fetchPriority="high" onError={() => setFailed(true)} className="h-full w-full object-cover" />
}
