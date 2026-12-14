import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import BeatDeck, { type DeckApi } from '../beats/loop/BeatDeck.tsx'
import LyricsPad from '../beats/loop/LyricsPad.tsx'
import BeatRow from '../beats/BeatRow.tsx'
import { beatPath, findBySlug, related, slugMap, typeLabel } from '../beats/catalog.ts'
import type { Beat } from '../beats/feed.ts'
import { cleanBeat, EMPTY, toParams } from '../beats/filters.ts'
import { priceOf, splitTitle } from '../beats/format.ts'
import { useCatalog } from '../beats/useCatalog.ts'
import { useCart } from '../cart/CartContext.tsx'
import { fetchLicenses, formatMoney } from '../cart/api.ts'
import { useContent } from '../content/ContentContext.tsx'
import { beatstarsUrl } from '../content/defaults.ts'
import { gsap, ScrollTrigger, useGSAP } from '../motion/gsap.ts'
import { revealBatch } from '../motion/useReveal.ts'
import { beatMeta, PAGES } from '../seo.ts'
import { usePageMeta } from '../usePageMeta.ts'
import NotFound from './NotFound.tsx'

const tagHref = (t: string) => `/beats?${toParams({ ...EMPTY, tag: [t] })}`

type Embedded = { beat: Beat; related: { slug: string; beat: Beat }[] }

/** Beat data (and its related beats) the server or the prerendered page put in <head>. */
function embedded(slug: string): Embedded | null {
  try {
    const el = document.getElementById('koast-beat')
    const data = el ? (JSON.parse(el.textContent ?? 'null') as { slug?: string; beat?: Beat; related?: { slug?: string; beat?: Beat }[] } | null) : null
    if (data?.slug !== slug || !data.beat?.id) return null
    const rel = (data.related ?? []).filter((r): r is { slug: string; beat: Beat } => !!r?.slug && !!r.beat?.id).map((r) => ({ slug: r.slug, beat: cleanBeat(r.beat) }))
    return { beat: cleanBeat(data.beat), related: rel }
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
  const beat = useMemo(() => findBySlug(all, slug) ?? first?.beat ?? null, [all, slug, first])
  // related: from the full catalog once it's here; until then (or if it never loads) the server's list
  const slugs = useMemo(() => {
    const m = slugMap(all)
    for (const r of first?.related ?? []) if (!m.has(r.beat.id)) m.set(r.beat.id, r.slug)
    return m
  }, [all, first])
  const more = useMemo(() => (beat && all.length ? related(beat, all, 5) : (first?.related ?? []).map((r) => r.beat)), [beat, all, first])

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
    <>
      <div ref={rootRef} className="gutter page page--tight">
        <nav aria-label="breadcrumb" className="pt-[var(--space-head-bottom)] pb-5">
          <Link to="/beats" className="link-quiet t-small text-mute lowercase">
            ← beats
          </Link>
        </nav>

        <BeatHero key={beat.id} beat={beat} />

        {more.length > 0 && (
          <section aria-labelledby="more-title" className="section">
            <h2 id="more-title" className="beat-reveal t-label">
              more like this
            </h2>
            <RelatedList beats={more} slugs={slugs} storeUrl={storeUrl} />
          </section>
        )}
      </div>
    </>
  )
}

/* Phone: cover beside label / name / price, then the player (pinned under the header while you
   write), buy, tags and the lyrics pad full width. md+: big cover left, everything else right. */
function BeatHero({ beat }: { beat: Beat }) {
  const cart = useCart()
  const titleId = useId()
  const { name } = splitTitle(beat.title)
  const type = typeLabel(beat)
  const price = priceOf(beat)
  const facts = [beat.bpm ? `${Math.round(beat.bpm)} bpm` : null, beat.key].filter(Boolean).join(' · ')
  const [isPlaying, setPlaying] = useState(false)
  const onApi = useCallback((api: DeckApi) => setPlaying(api.playing), [])
  const bulk = useContent().beats.bulkDeals.trim()
  const wav = useWavPrice(beat.id)

  return (
    <section
      aria-labelledby={titleId}
      data-playing={isPlaying || undefined}
      className="beat-reveal feat-kit grid grid-cols-[minmax(0,44%)_minmax(0,1fr)] items-end gap-x-4 gap-y-5 border-t border-line pt-5 sm:gap-x-6 md:grid-cols-12 md:items-start md:gap-x-10 md:pt-8"
    >
      <div className="md:col-span-5 md:row-span-2">
        <span className="frame clean block aspect-square w-full">
          <Cover src={beat.artwork} alt={`${name} cover art`} />
        </span>
      </div>

      <div className="min-w-0 md:col-span-7">
        <p className="t-label">{facts || 'beat'}</p>
        <h1 id={titleId} className="beat-display mt-2 md:mt-3">
          {name}
        </h1>
        {type && <p className="t-small mt-2 text-mute md:mt-3 md:text-base">{type}</p>}
        <p className="mt-2 flex flex-wrap items-baseline gap-x-3 font-bold tabular-nums md:mt-3 md:text-lg">
          <span className="whitespace-nowrap">
            <span className="t-small mr-1.5 font-normal text-mute">from</span>
            {price}
          </span>
          {wav && (
            <span className="whitespace-nowrap">
              <span className="t-small mr-1.5 font-normal text-mute">wav</span>
              {wav}
            </span>
          )}
        </p>
      </div>

      <div className="col-span-2 min-w-0 md:col-span-7 md:col-start-6">
        <BeatDeck beat={beat} name={name} onApi={onApi} />

        <button
          type="button"
          onClick={() => cart.pick(beat)}
          className="btn-solid mt-5 w-full justify-center tabular-nums"
          aria-haspopup="dialog"
          aria-label={`buy ${name}, from ${price}, choose a license`}
        >
          buy · from {price}
        </button>
        {bulk && <p className="t-small mt-2.5 text-center text-mute lowercase">{bulk}</p>}
        <LyricsPad beat={beat} />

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

/** This beat's live WAV lease price from BeatStars, or null (no WAV lease, or the lookup failed). */
function useWavPrice(id: string) {
  const [wav, setWav] = useState<{ id: string; text: string } | null>(null)
  useEffect(() => {
    let alive = true
    fetchLicenses(id).then(
      ({ licenses }) => {
        const l = licenses.find((x) => /\bwav\b/i.test(x.title) && !x.exclusive && !x.offerOnly && x.price !== null)
        if (alive) setWav(l?.price != null ? { id, text: formatMoney({ amount: l.price, currency: 'USD' }) } : null)
      },
      () => alive && setWav(null),
    )
    return () => {
      alive = false
    }
  }, [id])
  return wav?.id === id ? wav.text : null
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
