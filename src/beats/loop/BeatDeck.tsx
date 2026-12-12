import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { playUrls } from '../audio.ts'
import type { Beat } from '../feed.ts'
import PlayGlyph from '../PlayGlyph.tsx'
import { usePlayer } from '../player.tsx'
import { fullPoints, sectionPoints, type Grid } from './analyze.ts'
import { LoopEngine, type LoopInfo, type Region } from './engine.ts'

/**
 * The beat page's one player: play, one waveform, loop. One audio source (LoopEngine).
 * Loop off plays the beat through; 4/8/16 loop that many bars from the one; full loops the beat.
 * Tap the wave: loop off seeks, a section loop moves to the section you tapped (on the next bar).
 */
type Len = 'off' | 4 | 8 | 16 | 'full'
const LENS: Len[] = [4, 8, 16, 'full']
const WAVE = 64

export type DeckApi = { toggle: () => void; playing: boolean }

export default function BeatDeck({ beat, name, onApi }: { beat: Beat; name: string; onApi?: (api: DeckApi) => void }) {
  // keyed on the strings: the beat object is swapped when the catalog lands; the audio must not be
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const engine = useMemo(() => new LoopEngine(playUrls(beat)), [beat.id, beat.preview])
  const [info, setInfo] = useState<LoopInfo | null>(null)
  const [len, setLen] = useState<Len>('off')
  const [start, setStart] = useState(0) // first bar of the section
  const [playing, setPlaying] = useState(false)
  const [pos, setPos] = useState(0)
  const [decoded, setDecoded] = useState<number[] | null>(null)
  const want = useRef(false) // tapped play before the audio was ready
  const player = usePlayer()

  useEffect(() => {
    const ctrl = new AbortController()
    engine.onEnd = () => setPlaying(false)
    engine.load(beat.bpm, ctrl.signal).then(
      (i) => {
        setInfo(i)
        setDecoded(engine.peaks(WAVE))
        if (i.mode === 'buffer') {
          const g = i.grid
          console.info('[koast loop]', g.verified ? 'grid locked' : `full-beat loop only: ${g.reason}`, {
            bpm: beat.bpm,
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
      },
      () => {},
    )
    return () => {
      ctrl.abort()
      engine.dispose()
    }
  }, [engine, beat.bpm])

  const grid: Grid | null = info?.mode === 'buffer' ? info.grid : null
  const exact = !!grid?.verified
  const total = engine.length || (info?.mode === 'buffer' ? info.duration * engine.sampleRate : 0)

  const regionFor = useCallback(
    (l: Len, s: number): Region | null => {
      if (l === 'off') return null
      if (!grid) return [0, total] // element fallback: the element loops the whole file
      if (l === 'full' || !exact) return fullPoints(grid)
      return sectionPoints(grid, Math.max(0, Math.min(s, grid.bars - l)), l)
    },
    [grid, exact, total],
  )
  const region = regionFor(len, start)

  const play = useCallback(async () => {
    if (player.playing && player.beat) player.toggle(player.beat) // one sound at a time
    await engine.play(engine.position(), regionFor(len, start))
    setPlaying(engine.playing)
  }, [engine, player, regionFor, len, start])

  const toggle = useCallback(() => {
    if (engine.playing) {
      engine.pause()
      setPlaying(false)
      return
    }
    engine.unlock() // inside the tap, before anything awaits (iOS)
    if (!info) {
      want.current = true
      setPlaying(true) // reads as playing while the audio lands
      return
    }
    void play()
  }, [engine, info, play])

  // a tap that came in before the audio was ready
  useEffect(() => {
    if (info && want.current) {
      want.current = false
      void play()
    }
  }, [info, play])

  useEffect(() => onApi?.({ toggle, playing }), [onApi, toggle, playing])

  // the grid's player (related beats) takes over: stop here
  useEffect(() => {
    if (player.playing && engine.playing) {
      engine.pause()
      setPlaying(false)
    }
  }, [player.playing, engine])

  // playhead: read the audio clock each frame (display only, never timing)
  useEffect(() => {
    if (!playing) {
      setPos(engine.position())
      return
    }
    let raf = 0
    const tick = () => {
      setPos(engine.position())
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, engine])

  const barAt = (s: number) => (grid && grid.bar > 0 ? Math.floor((s - grid.t0) / grid.bar) : 0)

  const choose = (l: Len) => {
    if (l === len) return
    let s = start
    if (typeof l === 'number' && grid) {
      // keep the section under the playhead; stopped and never played: start where the drums are in
      const at = playing || pos > 0 ? Math.max(0, barAt(engine.position())) : grid.drop
      s = Math.max(0, Math.min(Math.floor(at / l) * l, grid.bars - l))
    }
    setLen(l)
    setStart(s)
    engine.setLoop(regionFor(l, s), grid ? { t0: grid.t0, bar: grid.bar } : undefined)
  }

  const moveTo = (sample: number) => {
    if (typeof len === 'number' && exact && grid) {
      const s = Math.max(0, Math.min(Math.floor(Math.max(0, barAt(sample)) / len) * len, grid.bars - len))
      if (s === start) return
      setStart(s)
      engine.setLoop(regionFor(len, s), { t0: grid.t0, bar: grid.bar })
      return
    }
    void engine.seek(sample, region)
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

  const sounding = playing ? engine.loop() : null
  const loopBars = grid?.verified && sounding ? Math.round((sounding[1] - sounding[0]) / grid.bar) : null
  const barNow = grid?.verified && playing && pos >= grid.t0 ? barAt(pos) + 1 : null
  const inLoop = barNow && sounding && loopBars ? barAt(pos) - barAt(sounding[0]) + 1 : null
  const beatInBar = grid?.verified && playing && pos >= grid.t0 ? Math.floor(((pos - grid.t0) % grid.bar) / (grid.bar / 4)) : -1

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
        <span className={`deck-loop-icon ${len !== 'off' ? 'text-bone' : 'text-dim'}`} aria-hidden="true">
          <LoopGlyph />
        </span>
        <ul className="chip-group grid flex-1 grid-cols-4 gap-1.5" aria-label="loop">
          {LENS.map((l) => {
            const ok = l === 'full' || (exact && !!grid && typeof l === 'number' && grid.bars >= l)
            const on = len === l
            return (
              <li key={String(l)}>
                <button
                  type="button"
                  className="chip inline-flex min-h-10 w-full items-center justify-center rounded-full border text-sm tabular-nums"
                  aria-pressed={on}
                  aria-label={l === 'full' ? 'loop the whole beat' : `loop ${l} bars`}
                  disabled={!ok}
                  onClick={() => choose(on ? 'off' : l)}
                >
                  {l === 'full' ? 'all' : l}
                </button>
              </li>
            )
          })}
        </ul>
        <p className="deck-count w-12 shrink-0 text-right tabular-nums" aria-hidden="true" data-testid="deck-counter">
          {inLoop && loopBars ? (
            <>
              <span className="text-bone">{inLoop}</span>
              <span className="text-dim">/{loopBars}</span>
            </>
          ) : barNow ? (
            <span className="text-mute">{barNow}</span>
          ) : null}
          <span className="mt-1 flex justify-end gap-1" style={{ visibility: beatInBar >= 0 ? 'visible' : 'hidden' }}>
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className="beat-dot" data-on={beatInBar === i || undefined} />
            ))}
          </span>
        </p>
      </div>
    </div>
  )
}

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
