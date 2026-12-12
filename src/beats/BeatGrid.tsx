import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import BeatRow from './BeatRow.tsx'
import { fetchBeats, type Beat } from './feed.ts'
import { fetchPopularity } from './popularity.ts'
import { Chip, FilterButton, FilterGroups, FilterSheet, SearchField, SortSelect } from './FilterControls.tsx'
import { apply, BPM_BUCKETS, cleanBeat, EMPTY, facets, filterCount, fromParams, isActive, SORTS, toParams, type Filters, type Group, type PopMap } from './filters.ts'
import NowPlaying from './NowPlaying.tsx'
import { BeatPlayerProvider } from './player.tsx'
import { gsap, ScrollTrigger, useGSAP } from '../motion/gsap.ts'
import { revealBatch } from '../motion/useReveal.ts'

type State = { status: 'loading' } | { status: 'ready'; beats: Beat[] } | { status: 'failed' }

const COLS = 'lg:grid-cols-[28px_56px_minmax(0,2.4fr)_64px_84px_minmax(0,1.4fr)_minmax(0,2fr)_auto] lg:gap-x-5'

export default function BeatGrid({ storeUrl }: { storeUrl: string }) {
  const [state, setState] = useState<State>({ status: 'loading' })
  const [params, setParams] = useSearchParams()
  const filters = useMemo(() => fromParams(params), [params])
  const [sheetOpen, setSheetOpen] = useState(false)
  // real BeatStars play/sale counts for "most popular"; null = loading, false = unavailable (sort hidden)
  const [pop, setPop] = useState<PopMap | null | false>(null)
  // once the visitor filters or sorts, rows stop scroll-revealing: a reordered list must never leave a row hidden
  const [touched, setTouched] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)

  // Live on every visit (no build-time snapshot). A slow or hung network gives up after 15s and
  // shows the store fallback with a retry, instead of an endless skeleton.
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const ctrl = new AbortController()
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      ctrl.abort()
    }, 15_000)
    const gaveUp = () => timedOut || !ctrl.signal.aborted
    fetchBeats(ctrl.signal)
      .then((beats) => setState(beats.length ? { status: 'ready', beats: beats.map(cleanBeat) } : { status: 'failed' }))
      .catch(() => {
        if (gaveUp()) setState({ status: 'failed' })
      })
      .finally(() => clearTimeout(timer))
    fetchPopularity(ctrl.signal)
      .then(setPop)
      .catch(() => {
        if (gaveUp()) setPop(false)
      })
    return () => {
      clearTimeout(timer)
      ctrl.abort()
    }
  }, [attempt])
  const retry = useCallback(() => {
    setState({ status: 'loading' })
    setPop(null)
    setAttempt((n) => n + 1)
  }, [])

  const update = useCallback(
    (next: Filters) => {
      setTouched(true)
      setParams(toParams(next), { replace: true, preventScrollReset: true })
    },
    [setParams],
  )
  const toggle = useCallback(
    (g: Group, id: string) => {
      const list = filters[g]
      update({ ...filters, [g]: list.includes(id) ? list.filter((x) => x !== id) : [...list, id] })
    },
    [filters, update],
  )
  const closeSheet = useCallback(() => setSheetOpen(false), [])
  const clearAll = useCallback(() => update({ ...EMPTY, sort: filters.sort }), [filters.sort, update])

  const all = state.status === 'ready' ? state.beats : []
  const shown = useMemo(() => apply(all, filters, pop || null), [all, filters, pop])
  const sorts = pop === false ? SORTS.filter((x) => x.id !== 'popular') : SORTS
  const sortValue = pop === false && filters.sort === 'popular' ? 'new' : filters.sort
  const fac = useMemo(() => facets(all, filters), [all, filters])
  const nFilters = filterCount(filters)
  const active = isActive(filters)

  // Rows arrive after the page's own reveals were set up, so they get their own batch
  // (gsap-scrolltrigger: batch + responsive batchMax, refresh once the layout changes).
  useGSAP(
    () => {
      if (!all.length || touched) {
        ScrollTrigger.refresh()
        return
      }
      const rows = gsap.utils.toArray<HTMLElement>('.beat-row')
      const mm = revealBatch(rows, { y: 12, batchMax: () => (window.innerWidth < 1024 ? 6 : 10) })
      ScrollTrigger.refresh()
      return () => mm.revert()
    },
    { scope: listRef, dependencies: [all.length, touched], revertOnUpdate: true },
  )
  useEffect(() => {
    if (!touched || !listRef.current) return
    // rows that never scrolled in still carry the reveal's hidden state: clear it outright
    const rows = listRef.current.querySelectorAll<HTMLElement>('.beat-row')
    gsap.killTweensOf(rows)
    gsap.set(rows, { clearProps: 'opacity,visibility,transform' })
    ScrollTrigger.refresh()
  }, [shown, touched])

  if (state.status === 'failed') {
    return (
      <div className="panel flex flex-col gap-6 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-10" data-testid="store-fallback">
        <div>
          <h2 className="t-headline">the store.</h2>
          <p className="mt-3 max-w-[52ch] text-mute">the beat list couldn't load right now. the full catalog is on beatstars.</p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-3">
          <button type="button" onClick={retry} className="btn-line">
            try again
          </button>
          <a href={storeUrl} target="_blank" rel="noopener noreferrer" className="btn-solid">
            view full store ↗
          </a>
        </div>
      </div>
    )
  }

  const ready = state.status === 'ready'
  const groups = <FilterGroups facets={fac} filters={filters} onToggle={toggle} className="grid gap-8" />

  // active filter pills (each removable), in group order
  const pills: { g: Group; id: string; label: string }[] = [
    ...filters.bpm.map((id) => ({ g: 'bpm' as const, id, label: `${BPM_BUCKETS.find((b) => b.id === id)?.label ?? id} bpm` })),
    ...filters.key.map((id) => ({ g: 'key' as const, id, label: id })),
    ...filters.price.map((id) => ({ g: 'price' as const, id, label: `from $${id}` })),
    ...filters.tag.map((id) => ({ g: 'tag' as const, id, label: id })),
  ]

  return (
    <div ref={listRef}>
      {/* toolbar: search, one filters control (opens the drawer / sheet), sort. Sticky under the header. */}
      <div
        className="gutter sticky z-30 border-y border-line bg-ink/90 py-3 backdrop-blur-md"
        style={{ top: 'calc(var(--header-h) + env(safe-area-inset-top))', marginInline: 'calc(-1 * max(var(--gutter), env(safe-area-inset-left)))' }}
        data-testid="beat-toolbar"
      >
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:gap-3">
          <SearchField value={filters.q} onChange={(q) => update({ ...filters, q })} />
          <div className="grid grid-cols-2 gap-2 lg:flex lg:shrink-0">
            <FilterButton count={nFilters} open={sheetOpen} disabled={!ready} onClick={() => setSheetOpen(true)} />
            <SortSelect value={sortValue} options={sorts} onChange={(sort) => update({ ...filters, sort })} />
          </div>
        </div>
      </div>

      {/* result count + active filters */}
      <div className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 border-b border-line py-3">
        <p className="t-label tabular-nums" aria-live="polite" data-testid="beat-count">
          {ready ? (active ? `${shown.length} of ${all.length} beats` : `${all.length} beats`) : 'loading beats'}
        </p>
        {pills.length > 0 && (
          <ul className="flex flex-wrap gap-2" aria-label="active filters">
            {pills.map((p) => (
              <li key={`${p.g}-${p.id}`}>
                <Chip pressed onClick={() => toggle(p.g, p.id)} label={`remove filter ${p.label}`}>
                  {p.label}
                  <span aria-hidden="true">×</span>
                </Chip>
              </li>
            ))}
          </ul>
        )}
        {active && (
          <button type="button" onClick={clearAll} className="link-quiet ml-auto inline-flex min-h-10 items-center text-sm" data-testid="clear-all">
            clear all
          </button>
        )}
      </div>

      <div className={`hidden grid-cols-[56px_minmax(0,1fr)_auto] gap-x-4 border-b border-line py-3 lg:grid ${COLS}`} aria-hidden="true">
        {['#', '', 'title', 'bpm', 'key', 'tags', 'preview', 'price'].map((h, i) => (
          <span key={i} className={`t-label ${i === 7 ? 'text-right' : ''}`}>
            {h}
          </span>
        ))}
      </div>

      {!ready ? (
        <ul aria-busy="true" aria-label="loading beats">
          {Array.from({ length: 8 }, (_, i) => (
            <li key={i} className="flex items-center gap-3 border-b border-line py-3 sm:gap-4">
              <span className="size-14 shrink-0 rounded-[6px] border border-line bg-ink-3 sm:size-16 lg:ml-[48px]" />
              <span className="h-3 w-40 rounded-full bg-ink-3" />
            </li>
          ))}
        </ul>
      ) : (
        <BeatPlayerProvider>
          {shown.length ? (
            <ol data-testid="beat-grid" aria-label="beats">
              {shown.map((b, i) => (
                <li key={b.id}>
                  <BeatRow beat={b} index={i} storeUrl={storeUrl} activeTags={filters.tag} onTag={(t) => toggle('tag', t)} />
                </li>
              ))}
            </ol>
          ) : (
            <div className="py-16 text-center" data-testid="beat-empty">
              <p className="t-title lowercase">no beats match.</p>
              <p className="mt-2 text-mute">try another word, or loosen a filter.</p>
              <button type="button" onClick={clearAll} className="btn-solid mt-6">
                clear all
              </button>
            </div>
          )}
          <NowPlaying storeUrl={storeUrl} />
        </BeatPlayerProvider>
      )}

      <FilterSheet open={sheetOpen} onClose={closeSheet} resultCount={shown.length} onClear={clearAll} canClear={nFilters > 0}>
        {groups}
      </FilterSheet>
    </div>
  )
}
