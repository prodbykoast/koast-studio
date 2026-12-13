import { useCallback, useEffect, useMemo, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { useLocation } from 'react-router-dom'
import type { Region as Secs } from '../engine.ts'
import type { Beat } from '../feed.ts'
import PlayGlyph from '../PlayGlyph.tsx'
import { trackOf, useEngine, usePlayer } from '../player.tsx'
import { useContent } from '../../content/ContentContext.tsx'
import { fullPoints, sectionPoints, shiftGrid, type Grid } from './analyze.ts'
import { countAt } from './count.ts'

/**
 * The beat page's player: play, one waveform, loop. It drives the site's one audio engine, so a
 * beat started in the grid keeps playing straight through when its page opens, and keeps playing
 * (mini bar) when you leave. Loop off plays the beat through; 4/8/16 loop that many bars from the
 * one; all loops the beat. Tap the wave: loop off seeks, a section loop moves to the section you
 * tapped (on the next bar).
 */
type Size = 4 | 8 | 16 | 'full'
type Len = 'off' | Size // the loop that plays: off, or a size
type Region = [number, number] // samples
const LENS: Size[] = [4, 8, 16, 'full']
const WAVE = 64
// the loop you picked per beat, for this visit: leave the page and come back, it's still set
const picks = new Map<string, { size: Size; on: boolean; start: number }>()

export type DeckApi = { toggle: () => void; playing: boolean }

export default function BeatDeck({ beat, name, onApi }: { beat: Beat; name: string; onApi?: (api: DeckApi) => void }) {
  const { engine } = useEngine()
  const player = usePlayer()
  const { pathname } = useLocation()
  // keyed on the strings: the beat object is swapped when the catalog lands; the audio must not be
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const track = useMemo(() => trackOf(beat), [beat.id, beat.preview])
  const [info, setInfo] = useState(() => engine.prepared(beat.id))
  const pick = picks.get(beat.id)
  // the loop icon is the master switch; the pills pick the size it loops
  const [size, setSize] = useState<Size>(pick?.size ?? 4)
  const [on, setOn] = useState(pick?.on ?? false)
  const len: Len = on ? size : 'off'
  const [start, setStart] = useState(pick?.start ?? 0) // first bar of the section
  const [pos, setPos] = useState(0) // samples
  const current = engine.track?.id === beat.id
  const playing = current && engine.playing

  useEffect(() => {
    let live = true
    engine.prepare(track).then((i) => {
      if (!live) return
      setInfo(i)
      if (i.mode === 'buffer') {
        const g = i.grid
        console.info('[koast loop]', g.verified ? 'grid locked' : `full-beat loop only: ${g.reason}`, {
          bpm: track.bpm,
          sampleRate: g.sampleRate,
          barSamples: g.bar,
          t0: g.t0,
          bars: g.bars,
          drop: g.drop,
          residualMs: Number(g.residualMs.toFixed(3)),
          confidence: Number(g.confidence.toFixed(2)),
          hits: g.hits,
        })
      } else console.info('[koast loop] full-beat loop only:', i.reason)
    })
    return () => {
      live = false
    }
  }, [engine, track])

  // already playing when the page opened (grid, mini bar): the mini bar now links here
  useEffect(() => {
    if (current) player.claim(beat, pathname)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, beat.id, pathname])

  // admin's per-beat downbeat fix (stubborn beats), applied on top of the measured grid
  const fix = useContent().beats.loopFixes.find((f) => f.id === beat.id)?.shift ?? 0
  const measured = info?.mode === 'buffer' ? info.grid : null
  const grid: Grid | null = useMemo(() => (measured ? shiftGrid(measured, fix) : null), [measured, fix])
  const exact = !!grid?.verified
  const sr = grid?.sampleRate ?? 44100
  const total = (info?.mode === 'buffer' ? info.duration : current ? engine.duration() : 0) * sr
  const secs = (r: Region | null): Secs | null => (r ? [r[0] / sr, r[1] / sr] : null)
  const barGrid = grid ? { t0: grid.t0 / sr, bar: grid.bar / sr } : undefined

  const regionFor = useCallback(
    (l: Len, s: number): Region | null => {
      if (l === 'off') return null
      if (!grid) return total ? [0, total] : null // not decoded: the element loops the whole file
      if (l === 'full' || !exact) return fullPoints(grid)
      return sectionPoints(grid, Math.max(0, Math.min(s, grid.bars - l)), l)
    },
    [grid, exact, total],
  )
  const region = regionFor(len, start)

  const remember = (l: Len, s: number) => {
    const nextOn = l !== 'off'
    const nextSize = l === 'off' ? size : l
    setOn(nextOn)
    setSize(nextSize)
    setStart(s)
    picks.set(beat.id, { size: nextSize, on: nextOn, start: s })
  }

  // one tap: never awaits before the engine starts (iOS)
  const toggle = useCallback(() => {
    if (current) {
      if (engine.playing) engine.pause()
      else engine.play(undefined, { loop: secs(region) })
      return
    }
    player.claim(beat, pathname)
    const r = secs(region)
    engine.play(track, { from: r ? r[0] : 0, loop: r })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, engine, player, beat, pathname, track, region, sr])

  useEffect(() => onApi?.({ toggle, playing }), [onApi, toggle, playing])

  // playhead: read the audio clock each frame (display only, never timing)
  useEffect(() => {
    const read = () => setPos(current ? engine.heard() * sr : 0)
    read()
    if (!playing) return
    let raf = 0
    const tick = () => {
      read()
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, current, engine, sr])

  // 0-based bar holding sample `s`, same half-sample rule as the counter (count.ts)
  const barAt = (s: number) => (grid && grid.bar > 0 ? Math.floor((s - grid.t0 + 0.5) / grid.bar) : 0)

  const usable = (l: Size) => l === 'full' || (exact && !!grid && grid.bars >= l)

  /** Set the loop that plays: a size (turns the loop on) or 'off'. */
  const choose = (l: Len) => {
    if (l === len) return
    let s = start
    if (typeof l === 'number' && grid) {
      // keep the section under the playhead; stopped and never played: start where the drums are in
      // (the transport position, not the latency-delayed display one: the engine decides on it)
      const at = playing ? Math.max(0, barAt(engine.position() * sr)) : pos > 0 ? Math.max(0, barAt(pos)) : grid.drop
      s = Math.max(0, Math.min(Math.floor(at / l) * l, grid.bars - l))
    }
    remember(l, s)
    if (current) engine.setLoop(secs(regionFor(l, s)), barGrid)
  }

  const moveTo = (sample: number) => {
    if (typeof len === 'number' && exact && grid) {
      const s = Math.max(0, Math.min(Math.floor(Math.max(0, barAt(sample)) / len) * len, grid.bars - len))
      if (s === start) return
      remember(len, s)
      if (current) engine.setLoop(secs(regionFor(len, s)), barGrid)
      return
    }
    if (current) {
      engine.seek(sample / sr)
      if (!engine.playing) engine.play()
    } else {
      player.claim(beat, pathname)
      engine.play(track, { from: sample / sr, loop: secs(region) })
    }
    setPos(sample)
  }
  const onWave = (e: PointerEvent<HTMLDivElement>) => {
    if (!total) return
    const r = e.currentTarget.getBoundingClientRect()
    moveTo(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * total)
  }
  const onWaveKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!total) return
    const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!dir) return
    e.preventDefault()
    const step = typeof len === 'number' && exact && grid ? len * grid.bar : total / 20
    moveTo(Math.max(0, Math.min(total - 1, (typeof len === 'number' && region ? region[0] : pos) + dir * step)))
  }

  // the loop you hear (a queued jump counts once it's audible), counted from its own start
  const sounding = playing ? toSamples(engine.heardLoop(), sr) : null
  const count = grid?.verified && playing ? countAt(pos, grid, sounding) : null

  const decoded = info?.mode === 'buffer' ? info.peaks : null
  const peaks = useMemo(() => {
    const src = beat.peaks?.length ? beat.peaks : decoded
    if (!src?.length) return Array.from({ length: WAVE }, () => 0.14)
    const top = Math.max(...src) || 1
    return Array.from({ length: WAVE }, (_, i) => (src[Math.floor((i / WAVE) * src.length)] ?? 0) / top)
  }, [beat.peaks, decoded])
  const pct = (s: number) => (total ? Math.max(0, Math.min(100, (s / total) * 100)) : 0)
  const showRegion = region && len !== 'off' && total > 0
  const at = pct(pos)

  return (
    <div className="deck" data-testid="deck" data-exact={exact || undefined} data-playing={playing || undefined}>
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={toggle}
          aria-pressed={playing}
          aria-label={`${playing ? 'pause' : 'play'} ${name}`}
          className="deck-play"
          data-testid="deck-play"
        >
          <PlayGlyph playing={playing} size={14} />
        </button>
        <div
          role="slider"
          tabIndex={0}
          aria-label={typeof len === 'number' && exact ? 'loop section' : 'seek'}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(at)}
          aria-valuetext={typeof len === 'number' && exact && grid ? `bars ${start + 1} to ${start + len}` : `${Math.round(at)}%`}
          onPointerDown={onWave}
          onKeyDown={onWaveKey}
          className="deck-wave relative flex h-12 min-w-0 flex-1 cursor-pointer touch-none items-center gap-[2px]"
          data-testid="deck-wave"
        >
          {peaks.map((v, i) => {
            const x = ((i + 0.5) / WAVE) * 100
            const lit = showRegion ? x >= pct(region![0]) && x <= pct(region![1]) : x <= at
            return <span key={i} aria-hidden="true" className={`block min-w-px flex-1 rounded-full ${lit ? 'bg-bone' : 'bg-dim/40'}`} style={{ height: `${Math.max(8, v * 100)}%` }} />
          })}
          {showRegion && <span aria-hidden="true" className="loop-region pointer-events-none absolute inset-y-[-4px] rounded-[6px]" style={{ left: `${pct(region![0])}%`, width: `${pct(region![1]) - pct(region![0])}%` }} />}
          {(playing || pos > 0) && <span aria-hidden="true" className="deck-head pointer-events-none absolute inset-y-[-4px] w-px bg-bone" style={{ left: `${at}%` }} />}
        </div>
      </div>

      <div className="mt-3 flex items-center gap-3">
        <button
          type="button"
          className="deck-loop-icon"
          aria-pressed={on}
          aria-label="loop"
          data-testid="deck-loop"
          onClick={() => choose(on ? 'off' : usable(size) ? size : 'full')}
        >
          <LoopGlyph />
        </button>
        <ul className="chip-group grid flex-1 grid-cols-4 gap-1.5" aria-label="loop">
          {LENS.map((l) => {
            const ok = usable(l)
            const lit = on && size === l
            return (
              <li key={String(l)}>
                <button
                  type="button"
                  className="chip inline-flex min-h-10 w-full items-center justify-center rounded-full border text-sm tabular-nums"
                  aria-pressed={lit}
                  data-picked={(!on && size === l && ok) || undefined}
                  aria-label={l === 'full' ? 'loop the whole beat' : `loop ${l} bars`}
                  disabled={!ok}
                  onClick={() => choose(l)}
                >
                  {l === 'full' ? 'all' : l}
                </button>
              </li>
            )
          })}
        </ul>
        <p className="deck-count w-12 shrink-0 text-right tabular-nums" aria-hidden="true" data-testid="deck-counter">
          {count?.of ? (
            <>
              <span className="text-bone">{count.bar}</span>
              <span className="text-dim">/{count.of}</span>
            </>
          ) : count ? (
            <span className="text-mute">{count.bar}</span>
          ) : null}
          <span className="mt-1 flex justify-end gap-1" style={{ visibility: count ? 'visible' : 'hidden' }}>
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className="beat-dot" data-on={count?.beat === i || undefined} />
            ))}
          </span>
        </p>
      </div>
    </div>
  )
}

const toSamples = (r: Secs | null, sr: number): Region | null => (r ? [r[0] * sr, r[1] * sr] : null)

/* the loop arrows */
function LoopGlyph() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M17 2l3 3-3 3" />
      <path d="M4 11V9a4 4 0 0 1 4-4h12" />
      <path d="M7 22l-3-3 3-3" />
      <path d="M20 13v2a4 4 0 0 1-4 4H4" />
    </svg>
  )
}
