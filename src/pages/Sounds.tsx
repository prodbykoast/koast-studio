import { useId, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import PageHead from '../components/PageHead.tsx'
import { DEFAULTS, youtubeId, type Kit } from '../content/defaults.ts'
import { useContent, useContentReady } from '../content/ContentContext.tsx'
import { PlayDisc, VideoFrame } from '../components/InlineVideo.tsx'
import NotFound from './NotFound.tsx'
import { usePageMeta } from '../usePageMeta.ts'
import { PAGES, kitMeta } from '../seo.ts'

/*
 * /sounds: a MAKE WAVS-style pack grid (cover, name, type, price) plus every "sounds heard on" credit.
 * /sounds/:kit: one kit's own page (cover, number/type, name, price, full description, contents,
 * buy/download, and that kit's sounds heard on). Kits and credits come from content (editable in
 * /admin); if a saved list has no named kits, the built-in kits are used, so a bad save can't empty it.
 * No kit preview players: there is no kit preview audio, so none is faked. The only players are the
 * verified YouTube videos on the heard-on rows. No cart: every kit links to its own BeatStars page.
 */

const nameOf = (k: Kit) => k.name.trim().toLowerCase()
const slugOf = (k: Kit) => nameOf(k).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
const isFree = (k: Kit) => /^free$/i.test(k.price.trim())
const priceOf = (k: Kit) => (isFree(k) ? 'free' : k.price.trim())
const countOf = (k: Kit) => k.total.match(/^\d+\+?/)?.[0] ?? ''
const ctaOf = (k: Kit) => (isFree(k) ? `download ${nameOf(k)}, free` : `buy ${nameOf(k)}${priceOf(k) ? `, ${priceOf(k)}` : ''}`)
const kitPath = (k: Kit) => `/sounds/${slugOf(k)}`

function useKits(): Kit[] {
  const { sounds } = useContent()
  const kits = sounds.kits.filter((k) => slugOf(k))
  return kits.length ? kits : DEFAULTS.sounds.kits
}

type Row = { track: string; artist: string; kit: Kit | null; kitLabel: string; video: string | null; cover: string }
function useCredits(only?: Kit): Row[] {
  const { sounds } = useContent()
  const kits = useKits()
  return sounds.credits
    .filter((c) => c.track.trim())
    .map((c) => {
      const kitLabel = c.kit.trim().toLowerCase()
      const kit = kits.find((k) => nameOf(k) === kitLabel) ?? null
      return { track: c.track.trim(), artist: c.artist.trim(), kit, kitLabel, video: youtubeId(c.video.trim()), cover: c.cover.trim() }
    })
    .filter((r) => !only || r.kit === only)
}

export default function Sounds() {
  usePageMeta(PAGES.sounds)
  const kits = useKits()
  const credits = useCredits()
  return (
    <div className="gutter page page--tight">
      <PageHead title="sounds." aside={<p className="t-label md:text-right">drum kits · instant download</p>} />

      {/* the pack grid: tap a kit for its own page */}
      <ul data-reveal className="grid grid-cols-2 gap-x-3 gap-y-8 sm:gap-x-5 md:grid-cols-3 lg:grid-cols-4" aria-label="sound kits">
        {kits.map((kit, i) => (
          <KitCard key={`${i}-${kit.name}`} kit={kit} />
        ))}
      </ul>

      <HeardOn credits={credits} />
    </div>
  )
}

function KitCard({ kit }: { kit: Kit }) {
  const meta = [kit.type.trim().toLowerCase(), countOf(kit) && `${countOf(kit)} sounds`].filter(Boolean).join(' · ')
  return (
    <li>
      <Link to={kitPath(kit)} className="kit-card group block">
        <span className="frame clean block aspect-square w-full">
          <KitCover src={kit.cover} lazy alt={`${nameOf(kit)} cover art`} />
        </span>
        <span className="mt-3 flex items-baseline justify-between gap-3">
          <span className="min-w-0 truncate text-lg leading-tight font-extrabold tracking-[-0.02em] lowercase sm:text-xl">{nameOf(kit)}</span>
          <span className="shrink-0 font-bold tabular-nums">{priceOf(kit)}</span>
        </span>
        {meta && <span className="t-small mt-1 block text-mute lowercase">{meta}</span>}
      </Link>
    </li>
  )
}

/* /sounds/:kit */
export function KitPage() {
  const { kit: slug } = useParams()
  const ready = useContentReady()
  const kits = useKits()
  const i = kits.findIndex((k) => slugOf(k) === slug)
  const kit = i >= 0 ? kits[i] : undefined
  const credits = useCredits(kit)
  usePageMeta(kit ? kitMeta(kit) : ready ? PAGES.notFound : null)
  // a kit renamed in /admin only exists once saved content lands: wait before calling it missing
  if (!kit) return ready ? <NotFound /> : <div className="gutter page" aria-busy="true" />
  return (
    <div className="gutter page page--tight">
      <nav aria-label="breadcrumb" className="pt-[var(--space-head-bottom)] pb-5">
        <Link to="/sounds" className="link-quiet t-small text-mute lowercase">
          ← sounds
        </Link>
      </nav>
      <FeaturedKit kit={kit} n={i + 1} />
      <HeardOn credits={credits} />
    </div>
  )
}

function HeardOn({ credits }: { credits: Row[] }) {
  if (!credits.length) return null
  return (
    <section aria-labelledby="heard-title" className="heard">
      <h2 id="heard-title" className="t-label">
        sounds heard on
      </h2>
      <ul data-reveal className="mt-4 grid border-t border-line md:grid-cols-2 md:gap-x-10">
        {credits.map((h, i) => (
          <HeardRow key={`${i}-${h.artist}-${h.track}`} row={h} />
        ))}
      </ul>
    </section>
  )
}

/* One kit, MAKE WAVS pattern. phone: cover beside label / name / price, the copy, contents and
   a full-width button below. md+: big cover left, everything else right. */
function FeaturedKit({ kit, n }: { kit: Kit; n: number }) {
  const free = isFree(kit)
  const price = priceOf(kit)
  const titleId = useId()
  const desc = kit.description.filter((p) => p.trim())
  const contents = kit.contents.filter((c) => c.trim())
  const count = countOf(kit)
  return (
    <section aria-labelledby={titleId} data-reveal className="feat-kit grid grid-cols-[minmax(0,44%)_minmax(0,1fr)] items-end gap-x-4 gap-y-5 border-t border-line pt-5 sm:gap-x-6 md:grid-cols-12 md:items-start md:gap-x-10 md:pt-8">
      <a href={kit.href} target="_blank" rel="noopener noreferrer" aria-label={ctaOf(kit)} className="block md:col-span-5 md:row-span-2">
        <span className="frame clean block aspect-square w-full">
          <KitCover src={kit.cover} alt={`${nameOf(kit)} cover art`} priority />
        </span>
      </a>
      <div className="min-w-0 md:col-span-7">
        <p className="t-label">{[String(n).padStart(2, '0'), kit.type.trim().toLowerCase()].filter(Boolean).join(' · ')}</p>
        <h1 id={titleId} className="kit-display kit-display--feat mt-2 md:mt-3">
          {nameOf(kit)}
        </h1>
        <p className="mt-2 font-bold tabular-nums md:mt-3 md:text-lg">
          {price}
          {count && <span className="t-small ml-2 font-normal text-mute">{count} sounds</span>}
        </p>
      </div>
      <div className="col-span-2 min-w-0 md:col-span-7 md:col-start-6">
        {desc.length > 0 && (
          <div className="kit-copy text-mute" style={{ maxWidth: 'var(--measure)' }}>
            {desc.map((p, j) => (
              <p key={`${j}-${p.slice(0, 24)}`}>{p}</p>
            ))}
          </div>
        )}
        {(contents.length > 0 || kit.total.trim()) && (
          <ul className="t-small mt-5 grid gap-y-1 border-t border-line pt-4 text-bone" aria-label={`${nameOf(kit)} contents`}>
            {contents.map((c, j) => (
              <li key={`${j}-${c}`}>{c}</li>
            ))}
            {kit.total.trim() && <li className="pt-1 text-mute">{kit.total}</li>}
          </ul>
        )}
        {kit.href.trim() && (
          <a href={kit.href} target="_blank" rel="noopener noreferrer" aria-label={ctaOf(kit)} className={`${free ? 'btn-line' : 'btn-solid'} mt-6 w-full justify-center`}>
            {free ? 'download free' : `buy now${price ? ` · ${price}` : ''}`} ↗
          </a>
        )}
      </div>
    </section>
  )
}

/* Song artwork for a heard-on row; a missing or failed file falls back to the kit cover. */
function CreditCover({ cover, kit }: { cover: string; kit: Kit | null }) {
  const [failed, setFailed] = useState(false)
  if (!cover || failed) return <KitCover src={kit?.cover ?? ''} lazy />
  return <img draggable={false} src={cover} alt="" width={640} height={640} loading="lazy" decoding="async" onError={() => setFailed(true)} className="h-full w-full object-cover" />
}

/* Kit artwork. A dropped request (flaky mobile data) retries once with a cache-busting URL; if that
   fails too, or there is no image, the frame stays a clean ink tile, never a broken-image icon.
   Covers sit in fixed square frames, so the 1200 size hint can't shift layout whatever the file is. */
function KitCover({ src, lazy, alt = '', priority }: { src: string; lazy?: boolean; alt?: string; priority?: boolean }) {
  const [tries, setTries] = useState(0)
  if (!src || tries > 1) return <span aria-hidden="true" className="block h-full w-full bg-ink-3" data-cover-failed />
  return (
    <img draggable={false}
      src={tries ? `${src}${src.includes('?') ? '&' : '?'}r=1` : src}
      alt={alt}
      width={1200}
      height={1200}
      loading={lazy ? 'lazy' : undefined}
      fetchPriority={priority ? 'high' : undefined}
      decoding="async"
      onError={() => setTries((t) => t + 1)}
      className="h-full w-full object-cover"
    />
  )
}

function HeardRow({ row }: { row: Row }) {
  const { artist, track, kit, kitLabel, video, cover } = row
  const [open, setOpen] = useState(false)
  const id = useId()
  const label = [artist, track].filter(Boolean).join(' - ')
  return (
    <li className="border-b border-line py-4">
      <div className="grid grid-cols-[48px_minmax(0,1fr)_auto] items-center gap-x-4 sm:grid-cols-[56px_minmax(0,1fr)_auto]">
        <span className="frame clean block size-12 sm:size-14">
          <CreditCover cover={cover} kit={kit} />
        </span>
        <div className="min-w-0">
          {kitLabel && <p className="t-label truncate">{kit ? nameOf(kit) : kitLabel} sounds</p>}
          <p className="mt-1 text-lg leading-tight font-extrabold tracking-[-0.02em]">{track}</p>
          {artist && <p className="t-small truncate text-mute">{artist}</p>}
        </div>
        {video ? <PlayDisc open={open} label={label} onClick={() => setOpen((v) => !v)} controls={id} /> : <span aria-hidden="true" className="size-11" />}
      </div>
      {video && open && (
        <div className="mt-4">
          <VideoFrame id={id} videoId={video} title={label} />
        </div>
      )}
    </li>
  )
}
