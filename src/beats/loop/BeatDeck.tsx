import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { useLocation } from 'react-router-dom'
import type { Region as Secs } from '../engine.ts'
import type { Beat } from '../feed.ts'
import PlayGlyph from '../PlayGlyph.tsx'
import { setSpaceDefault, trackOf, useEngine, usePlayer } from '../player.tsx'
import { useContent } from '../../content/ContentContext.tsx'
import { fullPoints, sectionPoints, shiftGrid, type Grid } from './analyze.ts'
import { countAt } from './count.ts'
import DeckWave from './DeckWave.tsx'

/**
 * The beat page's player: play, one waveform, loop. It drives the site's one audio engine, so a
 * beat started in the grid keeps playing straight through when its page opens, and keeps playing
 * (mini bar) when you leave. Loop off plays the beat through; 4/8/16 loop that many bars from the
 * bar line nearest the playhead (resizing a loop that still holds it keeps its start); all loops
 * the beat. Tap the wave: loop off seeks, a section loop moves to the section you
 * tapped (on the next bar).
 */
type Size = 4 | 8 | 16 | 'full'
type Len = 'off' | Size // the loop that plays: off, or a size
type Region = [number, number] // samples
const LENS: Size[] = [4, 8, 16, 'full']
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
  // space with nothing loaded starts this beat (with its loop)
  useEffect(() => {
    setSpaceDefault(toggle)
    return () => setSpaceDefault(null)
  }, [toggle])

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

  const usable = (l: Size) => l === 'full' || (exact && !!grid && grid.bars >= l)

  /** Set the loop that plays: a size (turns the loop on) or 'off'. */
  const choose = (l: Len) => {
    if (l === len) return
    let s = start
    let defer = 0 // ms to wait before handing the loop to the engine (see below)
    if (typeof l === 'number' && grid) {
      const fit = (b: number) => Math.max(0, Math.min(b, grid.bars - l))
      // the playhead in bars (fractional). Playing: the transport position, not the latency-delayed
      // display one: the engine decides on it. Stopped: where the playhead sits.
      const here = playing ? (engine.position() * sr - grid.t0) / grid.bar : pos > 0 ? (pos - grid.t0) / grid.bar : null
      if (here === null) s = fit(grid.drop) // never played: start where the drums are in
      else if (typeof len === 'number' && here >= start && here < start + l) s = fit(start) // resizing a loop that still holds the playhead: keep its start (no phrase jump)
      else s = fit(Math.round(here)) // the loop starts at the bar line nearest the playhead
      // rounded forward onto a bar line the playhead is about to cross: the engine hands over on that
      // line, onto the very same sample (seamless). Too close to it to schedule (<40ms), the engine
      // would wait a whole bar and repeat one; set the loop just after the line instead, when the
      // loop already holds the playhead and its points simply go live.
      if (playing && here !== null && s > here) {
        const left = ((s - here) * grid.bar) / sr
        if (left < 0.06) defer = Math.ceil(left * 1000) + 30
      }
    }
    remember(l, s)
    if (!current) return
    const region = secs(regionFor(l, s))
    if (defer) {
      const mine = picks.get(beat.id)
      // still this beat and still this pick (no other tap in between)
      window.setTimeout(() => engine.track?.id === beat.id && picks.get(beat.id) === mine && engine.setLoop(region, barGrid), defer)
    } else engine.setLoop(region, barGrid)
  }

  const loopMode = typeof len === 'number' && exact && !!grid
  // loop start for a tap at `sample`: the nearest bar line, kept so the whole loop fits
  const snapStart = (sample: number) =>
    grid && typeof len === 'number' ? Math.max(0, Math.min(Math.round((sample - grid.t0) / grid.bar), grid.bars - len)) : 0
  // a plain seek also lands on the nearest bar line once the grid is locked
  const snapSeek = (sample: number) =>
    exact && grid ? Math.max(0, Math.min(total - 1, grid.t0 + Math.round((sample - grid.t0) / grid.bar) * grid.bar)) : sample

  const commit = (s: number) => {
    if (typeof len !== 'number' || s === start) return
    remember(len, s)
    if (current) engine.setLoop(secs(regionFor(len, s)), barGrid)
  }
  const seekTo = (sample: number) => {
    if (current) {
      engine.seek(sample / sr)
      if (!engine.playing) engine.play()
    } else {
      player.claim(beat, pathname)
      engine.play(track, { from: sample / sr, loop: secs(region) })
    }
    setPos(sample)
  }

  // tap or drag: in loop mode a ghost follows the finger bar by bar and the loop moves on release
  const [ghost, setGhost] = useState<number | null>(null)
  const [tag, setTag] = useState<number | null>(null) // bar shown in the snap tag (1-based)
  const dragging = useRef(false)
  const lastSeek = useRef(-1)
  const tagTimer = useRef(0)
  const showTag = (barIndex: number | null) => {
    window.clearTimeout(tagTimer.current)
    if (barIndex === null) tagTimer.current = window.setTimeout(() => setTag(null), 650)
    else setTag(barIndex + 1)
  }
  const sampleAt = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * total
  }
  const track1 = (e: PointerEvent<HTMLDivElement>, first: boolean) => {
    const sample = sampleAt(e)
    if (loopMode) {
      const s = snapStart(sample)
      if (s !== ghost) {
        if (!first) navigator.vibrate?.(6)
        setGhost(s)
        showTag(s)
      }
      return
    }
    const to = snapSeek(sample)
    if (Math.abs(to - lastSeek.current) < 1) return
    lastSeek.current = to
    seekTo(to)
    if (exact && grid) showTag(Math.round((to - grid.t0) / grid.bar))
  }
  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!total || e.button > 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    dragging.current = true
    lastSeek.current = -1
    track1(e, true)
  }
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    if (dragging.current) track1(e, false)
  }
  const onUp = () => {
    if (!dragging.current) return
    dragging.current = false
    if (ghost !== null) commit(ghost)
    setGhost(null)
    showTag(null)
  }
  const onCancel = () => {
    dragging.current = false
    setGhost(null)
    showTag(null)
  }
  useEffect(() => () => window.clearTimeout(tagTimer.current), [])

  const onWaveKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!total) return
    const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!dir) return
    e.preventDefault()
    if (loopMode && grid && typeof len === 'number') {
      commit(Math.max(0, Math.min(start + dir * (e.shiftKey ? len : 1), grid.bars - len)))
      return
    }
    const step = exact && grid ? grid.bar * (e.shiftKey ? 4 : 1) : total / 20
    seekTo(snapSeek(Math.max(0, Math.min(total - 1, pos + dir * step))))
  }

  // the loop you hear (a queued jump counts once it's audible), counted from its own start
  const sounding = playing ? toSamples(engine.heardLoop(), sr) : null
  const count = grid?.verified && playing ? countAt(pos, grid, sounding) : null

  const wave = info?.mode === 'buffer' ? info.wave : null
  const ticks = useMemo(() => (grid?.verified ? { t0: grid.t0, bar: grid.bar, bars: grid.bars } : null), [grid])
  const pct = (s: number) => (total ? Math.max(0, Math.min(100, (s / total) * 100)) : 0)
  const showRegion = region && len !== 'off' && total > 0
  const at = pct(pos)
  const ghostRegion = ghost !== null && typeof len === 'number' ? regionFor(len, ghost) : null
  const lit: [number, number] | null = showRegion ? [pct(region![0]), pct(region![1])] : at > 0 ? [0, at] : null
  const tagAt = grid && tag !== null ? pct(grid.t0 + (tag - 1) * grid.bar) : 0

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
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onCancel}
          onKeyDown={onWaveKey}
          className="deck-wave relative min-w-0 flex-1 cursor-pointer touch-none"
          data-testid="deck-wave"
        >
          <DeckWave wave={wave} peaks={beat.peaks} total={total} ticks={ticks} lit={lit} />
          {showRegion && (
            <span aria-hidden="true" className="loop-region" style={{ left: `${pct(region![0])}%`, width: `${pct(region![1]) - pct(region![0])}%` }} />
          )}
          {ghostRegion && ghost !== start && (
            <span aria-hidden="true" className="loop-region" data-ghost="" style={{ left: `${pct(ghostRegion[0])}%`, width: `${pct(ghostRegion[1]) - pct(ghostRegion[0])}%` }} />
          )}
          {(playing || pos > 0) && <span aria-hidden="true" className="deck-head" style={{ left: `${at}%` }} />}
          <span aria-hidden="true" className="deck-tag" data-show={tag !== null || undefined} style={{ left: `min(${tagAt}%, calc(100% - 3.75rem))` }}>
            bar {tag ?? 1}
          </span>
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
