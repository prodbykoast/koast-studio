import { useEffect, useState } from 'react'
import BeatCard from './BeatCard.tsx'
import { fetchBeats, type Beat } from './feed.ts'
import { BeatPlayerProvider } from './player.tsx'
import { ScrollTrigger } from '../motion/gsap.ts'

type State = { status: 'loading' } | { status: 'ready'; beats: Beat[] } | { status: 'failed' }

export default function BeatGrid({ storeUrl }: { storeUrl: string }) {
  const [state, setState] = useState<State>({ status: 'loading' })

  useEffect(() => {
    const ctrl = new AbortController()
    fetchBeats(ctrl.signal)
      .then((beats) => setState(beats.length ? { status: 'ready', beats } : { status: 'failed' }))
      .catch(() => {
        if (!ctrl.signal.aborted) setState({ status: 'failed' })
      })
    return () => ctrl.abort()
  }, [])

  // the grid changes page height once it lands: keep the scroll reveals below it in the right place
  useEffect(() => {
    if (state.status !== 'loading') ScrollTrigger.refresh()
  }, [state.status])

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

  if (state.status === 'loading') {
    return (
      <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4" aria-busy="true" aria-label="loading beats">
        {Array.from({ length: 8 }, (_, i) => (
          <li key={i} className="aspect-[3/4.4] rounded-[8px] border border-line bg-ink-3" />
        ))}
      </ul>
    )
  }

  return (
    <BeatPlayerProvider>
      <p className="mb-4 text-[13px] text-dim tabular-nums" aria-live="polite">
        {state.beats.length} beats
      </p>
      <ul className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-4" data-testid="beat-grid">
        {state.beats.map((b) => (
          <li key={b.id}>
            <BeatCard beat={b} storeUrl={storeUrl} />
          </li>
        ))}
      </ul>
    </BeatPlayerProvider>
  )
}
