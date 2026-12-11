import { useEffect, useRef, useState } from 'react'
import BeatRow from './BeatRow.tsx'
import { fetchBeats, type Beat } from './feed.ts'
import NowPlaying from './NowPlaying.tsx'
import { BeatPlayerProvider } from './player.tsx'
import { gsap, ScrollTrigger, useGSAP } from '../motion/gsap.ts'
import { revealBatch } from '../motion/useReveal.ts'

type State = { status: 'loading' } | { status: 'ready'; beats: Beat[] } | { status: 'failed' }

const COLS = 'lg:grid-cols-[28px_56px_minmax(0,2.4fr)_64px_84px_minmax(0,1.4fr)_minmax(0,2fr)_auto] lg:gap-x-5'

export default function BeatGrid({ storeUrl }: { storeUrl: string }) {
  const [state, setState] = useState<State>({ status: 'loading' })
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const ctrl = new AbortController()
    fetchBeats(ctrl.signal)
      .then((beats) => setState(beats.length ? { status: 'ready', beats } : { status: 'failed' }))
      .catch(() => {
        if (!ctrl.signal.aborted) setState({ status: 'failed' })
      })
    return () => ctrl.abort()
  }, [])

  // Rows arrive after the page's own reveals were set up, so they get their own batch
  // (gsap-scrolltrigger: batch + responsive batchMax, refresh once the layout changes).
  const count = state.status === 'ready' ? state.beats.length : 0
  useGSAP(
    () => {
      if (!count) {
        ScrollTrigger.refresh()
        return
      }
      const rows = gsap.utils.toArray<HTMLElement>('.beat-row')
      const mm = revealBatch(rows, { y: 12, batchMax: () => (window.innerWidth < 1024 ? 6 : 10) })
      ScrollTrigger.refresh()
      return () => mm.revert()
    },
    { scope: listRef, dependencies: [count, state.status], revertOnUpdate: true },
  )

  if (state.status === 'failed') {
    return (
      <div className="panel flex flex-col gap-6 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-10" data-testid="store-fallback">
        <div>
          <h2 className="t-headline">the store.</h2>
          <p className="mt-3 max-w-[52ch] text-mute">the beat list couldn't load right now. the full catalog is on beatstars.</p>
        </div>
        <a href={storeUrl} target="_blank" rel="noopener noreferrer" className="btn-solid shrink-0">
          view full store ↗
        </a>
      </div>
    )
  }

  return (
    <div ref={listRef}>
      <div className="flex items-baseline justify-between gap-4 border-b border-line pb-3">
        <p className="t-label" aria-live="polite">
          {state.status === 'ready' ? `${state.beats.length} beats` : 'loading beats'}
        </p>
        <p className="t-label">play a cover · price to buy</p>
      </div>
      <div className={`hidden grid-cols-[56px_minmax(0,1fr)_auto] gap-x-4 border-b border-line py-3 lg:grid ${COLS}`} aria-hidden="true">
        {['#', '', 'title', 'bpm', 'key', 'tags', 'preview', 'price'].map((h, i) => (
          <span key={i} className={`t-label ${i === 7 ? 'text-right' : ''}`}>
            {h}
          </span>
        ))}
      </div>

      {state.status === 'loading' ? (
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
          <ol data-testid="beat-grid" aria-label="beats">
            {state.beats.map((b, i) => (
              <li key={b.id}>
                <BeatRow beat={b} index={i} storeUrl={storeUrl} />
              </li>
            ))}
          </ol>
          <NowPlaying storeUrl={storeUrl} />
        </BeatPlayerProvider>
      )}
    </div>
  )
}
