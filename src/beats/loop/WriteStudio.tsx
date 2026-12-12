import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import type { Beat } from '../feed.ts'
import { splitTitle } from '../format.ts'
import PlayGlyph from '../PlayGlyph.tsx'
import { usePlayer } from '../player.tsx'
import { fullPoints, sectionPoints, type Grid } from './analyze.ts'
import { LoopEngine, type LoopInfo } from './engine.ts'

/**
 * "write." on a beat page: a seamless loop of the beat and a lyrics pad, side by side on desktop,
 * stacked on a phone with the loop transport pinned under the header so it stays in reach while
 * the keyboard is up. No account: lyrics live in this browser (localStorage, one pad per beat).
 */
export default function WriteStudio({ beat }: { beat: Beat }) {
  const [bar, setBar] = useState<{ n: number; of: number } | null>(null)
  return (
    <section aria-labelledby="write-title" className="section" data-testid="write-studio">
      <div className="beat-reveal flex items-end justify-between gap-4 border-t border-line pt-6">
        <h2 id="write-title" className="t-headline">
          write.
        </h2>
        <p className="t-small pb-1 text-mute">loop it, write to it. saved on this device.</p>
      </div>
      <div className="mt-6 grid gap-6 md:grid-cols-12 md:gap-8">
        {/* a direct grid child, so it can stay pinned while the lyrics scroll under it */}
        <LoopPanel beat={beat} onBar={setBar} />
        <div className="beat-reveal md:col-span-7">
          <LyricsPad beat={beat} loopBar={bar} />
        </div>
      </div>
    </section>
  )
}

type Len = 'full' | 4 | 8 | 16
const LENS: Len[] = [4, 8, 16, 'full']
const WAVE_BARS = 72

function LoopPanel({ beat, onBar }: { beat: Beat; onBar: (b: { n: number; of: number } | null) => void }) {
  const engine = useMemo(() => new LoopEngine(beat.preview), [beat.preview])
  const [info, setInfo] = useState<LoopInfo | null>(null)
  const [len, setLen] = useState<Len>(8)
  const [start, setStart] = useState(0) // first bar of the section
  const [playing, setPlaying] = useState(false)
  const [peaks, setPeaks] = useState<number[] | null>(null)
  const [pos, setPos] = useState(0) // samples
  const [live, setLive] = useState<{ n: number; of: number } | null>(null) // what is actually sounding
  const player = usePlayer()

  useEffect(() => {
    const ctrl = new AbortController()
    engine.load(beat.bpm, ctrl.signal).then(
      (i) => {
        setInfo(i)
        setPeaks(engine.peaks(WAVE_BARS))
        if (i.mode === 'buffer') {
          const g = i.grid
          if (!g.verified) setLen('full')
          else if (g.bars < 8) setLen(g.bars >= 4 ? 4 : 'full')
          console.info('[koast loop]', g.verified ? 'grid locked' : `full-beat loop only: ${g.reason}`, {
            bpm: beat.bpm,
            barSamples: g.bar,
            t0: g.t0,
            bars: g.bars,
            residualMs: Number(g.residualMs.toFixed(3)),
            hits: g.hits,
          })
        } else {
          setLen('full')
          console.info('[koast loop] full-beat loop only:', i.reason)
        }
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
  const region = useMemo<[number, number] | null>(() => {
    if (!grid) return null
    if (len === 'full' || !exact) return fullPoints(grid)
    return sectionPoints(grid, Math.min(start, Math.max(0, grid.bars - len)), len)
  }, [grid, len, exact, start])

  // new region: playing -> lands on the current loop's end; stopped -> next play uses it
  useEffect(() => {
    if (region) engine.setRegion(region)
  }, [engine, region])

  // one player at a time: the preview bar pauses the loop, the loop pauses the preview
  useEffect(() => {
    if (player.playing && engine.playing) {
      engine.stop()
      setPlaying(false)
    }
  }, [player.playing, engine])

  const toggle = useCallback(async () => {
    if (engine.playing) {
      engine.stop()
      setPlaying(false)
      return
    }
    if (player.playing && player.beat) player.toggle(player.beat)
    if (info?.mode === 'element') await engine.play([0, 0])
    else if (region) await engine.play(region)
    setPlaying(engine.playing)
  }, [engine, info, player, region])

  // playhead + bar counter: read the audio clock each frame (display only, never timing)
  useEffect(() => {
    if (!playing) {
      setLive(null)
      onBar(null)
      return
    }
    let raf = 0
    const tick = () => {
      const p = engine.position()
      setPos(p)
      if (grid?.verified) {
        const [a, b] = engine.current()
        const of = Math.round((b - a) / grid.bar)
        const n = Math.min(of, Math.floor((p - a) / grid.bar) + 1)
        setLive((l) => (l?.n === n && l.of === of ? l : { n, of }))
        onBar({ n, of })
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, engine, grid, onBar])

  useEffect(() => () => onBar(null), [onBar])

  const total = info?.mode === 'buffer' ? info.duration * engine.sampleRate : 0
  const pct = (s: number) => (total ? (s / total) * 100 : 0)
  const beatInBar = grid?.verified && playing ? Math.floor((((pos - grid.t0) % grid.bar) + grid.bar) % grid.bar / (grid.bar / 4)) : -1
  // playing: the pass that is sounding (a new length lands at its end); stopped: the selection
  const barNow = live?.n ?? null
  const barsInLoop = live?.of ?? (grid?.verified && region ? Math.round((region[1] - region[0]) / grid.bar) : null)

  const pickBar = (sample: number) => {
    if (!grid?.verified || len === 'full') return
    const k = Math.floor((sample - grid.t0) / grid.bar)
    setStart(Math.max(0, Math.min(k, grid.bars - len)))
  }
  const onWave = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    pickBar(((e.clientX - r.left) / r.width) * total)
  }
  const onWaveKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!grid?.verified || len === 'full') return
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    e.preventDefault()
    setStart((s) => Math.max(0, Math.min(s + step, grid.bars - (len as number))))
  }

  const status = !info
    ? 'loading the loop…'
    : info.mode === 'element'
      ? "full-beat loop only: this browser couldn't open the audio for exact looping"
      : exact
        ? `locked to ${Math.round((60 * 4 * engine.sampleRate) / grid!.bar * 100) / 100} bpm · sample-accurate`
        : `full-beat loop only: ${grid!.reason}`

  const name = splitTitle(beat.title).name
  return (
    <div
      className="loop-panel sticky z-20 border-y border-line bg-ink/90 py-3 backdrop-blur-md md:col-span-5 md:self-start md:rounded-[var(--radius-panel)] md:border md:bg-ink-3 md:p-5 md:backdrop-blur-none"
      data-testid="loop-panel"
      data-exact={exact || undefined}
    >
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={toggle}
          disabled={!info}
          aria-pressed={playing}
          aria-label={playing ? `stop loop of ${name}` : `loop ${name}`}
          className="btn-solid loop-toggle min-w-28 shrink-0"
        >
          <PlayGlyph playing={playing} size={10} />
          {playing ? 'stop' : 'loop'}
        </button>
        <div className="min-w-0 flex-1">
          <p className="loop-count tabular-nums" aria-live="off" data-testid="loop-counter">
            {barNow && barsInLoop ? (
              <>
                <span className="text-bone">bar {barNow}</span>
                <span className="text-dim">/{barsInLoop}</span>
              </>
            ) : (
              <span className="text-dim">{barsInLoop ? `${barsInLoop} bars` : playing ? 'looping' : 'ready'}</span>
            )}
          </p>
          <span className="beat-dots mt-1 flex gap-1.5" aria-hidden="true">
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className="beat-dot" data-on={beatInBar === i || undefined} />
            ))}
          </span>
        </div>
      </div>

      <ul className="chip-group mt-3 grid grid-cols-4 gap-1.5" aria-label="loop length">
        {LENS.map((l) => {
          const fits = l === 'full' || (exact && !!grid && grid.bars >= l)
          return (
            <li key={String(l)}>
              <button
                type="button"
                className="chip inline-flex min-h-11 w-full items-center justify-center rounded-full border text-sm tabular-nums"
                aria-pressed={len === l}
                disabled={!fits}
                onClick={() => setLen(l)}
                title={fits ? undefined : grid?.reason ?? 'not available for this beat'}
              >
                {l === 'full' ? 'full' : `${l} bars`}
              </button>
            </li>
          )
        })}
      </ul>

      <div
        role="slider"
        tabIndex={exact && len !== 'full' ? 0 : -1}
        aria-label="loop position, in bars"
        aria-valuemin={1}
        aria-valuemax={grid?.bars ?? 1}
        aria-valuenow={start + 1}
        aria-valuetext={exact && len !== 'full' ? `bars ${start + 1} to ${start + (len as number)}` : 'whole beat'}
        onPointerDown={onWave}
        onKeyDown={onWaveKey}
        className={`loop-wave relative mt-3 flex h-10 touch-none items-center gap-[2px] md:h-14 ${exact && len !== 'full' ? 'cursor-pointer' : ''}`}
        data-testid="loop-wave"
      >
        {(peaks ?? Array.from({ length: WAVE_BARS }, () => 0.14)).map((v, i) => {
          const at = (i + 0.5) / WAVE_BARS
          const inside = region && total ? at >= region[0] / total && at <= region[1] / total : false
          return <span key={i} aria-hidden="true" className={`block min-w-px flex-1 rounded-full ${inside ? 'bg-bone' : 'bg-dim/35'}`} style={{ height: `${Math.max(8, v * 100)}%` }} />
        })}
        {region && total > 0 && (
          <span aria-hidden="true" className="loop-region pointer-events-none absolute inset-y-0 rounded-[4px]" style={{ left: `${pct(region[0])}%`, width: `${pct(region[1] - region[0])}%` }} />
        )}
        {playing && total > 0 && <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 w-px bg-bone" style={{ left: `${pct(pos)}%` }} />}
      </div>
      <p className="t-small mt-2 text-dim" data-testid="loop-status">
        {status}
        {exact && len !== 'full' ? ' · tap the wave to move the loop' : ''}
      </p>
    </div>
  )
}

/* ---- lyrics: autosaved per beat in this browser ---- */
const lyricsKey = (id: string) => `koast-lyrics:${id}`

function readLyrics(id: string) {
  try {
    return localStorage.getItem(lyricsKey(id)) ?? ''
  } catch {
    return ''
  }
}

function LyricsPad({ beat, loopBar }: { beat: Beat; loopBar: { n: number; of: number } | null }) {
  const [text, setText] = useState(() => readLyrics(beat.id))
  const [saved, setSaved] = useState<'saved' | 'saving' | 'failed' | null>(null)
  const [caret, setCaret] = useState(0)
  const [copied, setCopied] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const ref = useRef<HTMLTextAreaElement>(null)
  const first = useRef(true)

  useEffect(() => {
    setText(readLyrics(beat.id))
    first.current = true
  }, [beat.id])

  // autosave, debounced: every pause in typing is a save, and leaving the page flushes it
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    setSaved('saving')
    const save = () => {
      try {
        if (text) localStorage.setItem(lyricsKey(beat.id), text)
        else localStorage.removeItem(lyricsKey(beat.id))
        setSaved('saved')
      } catch {
        setSaved('failed')
      }
    }
    const t = setTimeout(save, 350)
    window.addEventListener('pagehide', save)
    return () => {
      clearTimeout(t)
      window.removeEventListener('pagehide', save)
    }
  }, [text, beat.id])

  useEffect(() => {
    if (!confirm) return
    const t = setTimeout(() => setConfirm(false), 3000)
    return () => clearTimeout(t)
  }, [confirm])

  const lines = text.split('\n')
  const bars = lines.filter((l) => l.trim()).length
  const words = text.trim() ? text.trim().split(/\s+/).length : 0
  // the bar the caret is on: one written line = one bar
  const before = text.slice(0, caret).split('\n')
  const doneBefore = before.slice(0, -1).filter((l) => l.trim()).length
  const curBar = doneBefore + 1

  const copy = async () => {
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      ref.current?.select()
      document.execCommand('copy')
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 1400)
  }
  const clear = () => {
    if (!confirm) return setConfirm(true)
    setConfirm(false)
    setText('')
    ref.current?.focus()
  }
  const trackCaret = () => setCaret(ref.current?.selectionStart ?? 0)

  return (
    <div className="lyrics" data-testid="lyrics-pad">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={`lyrics-${beat.id}`} className="t-label">
          lyrics
        </label>
        <p className="t-small text-dim tabular-nums" aria-live="polite" data-testid="lyrics-saved">
          {saved === 'saving' ? 'saving…' : saved === 'saved' ? 'saved' : saved === 'failed' ? "couldn't save on this device" : text ? 'saved' : ''}
        </p>
      </div>
      <textarea
        id={`lyrics-${beat.id}`}
        ref={ref}
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          setCaret(e.target.selectionStart)
        }}
        onSelect={trackCaret}
        onKeyUp={trackCaret}
        onClick={trackCaret}
        placeholder={'one line, one bar.\nloop it and write.'}
        spellCheck
        autoCapitalize="off"
        className="lyrics-area mt-2"
        data-testid="lyrics-input"
      />
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <p className="t-small text-mute tabular-nums" data-testid="lyrics-count">
          <span className="text-bone">bar {curBar}</span> · {bars} {bars === 1 ? 'bar' : 'bars'} · {words} {words === 1 ? 'word' : 'words'}
          {bars > 0 && <span className="text-dim"> · {bars % 16 === 0 ? `${bars / 16} × 16` : `${bars % 16}/16`}</span>}
          {loopBar && <span className="text-dim"> · loop bar {loopBar.n}/{loopBar.of}</span>}
        </p>
        <div className="flex gap-2">
          <button type="button" onClick={copy} disabled={!text} className="btn-line min-w-24" data-added={copied || undefined} data-testid="lyrics-copy">
            {copied ? 'copied ✓' : 'copy'}
          </button>
          <button type="button" onClick={clear} disabled={!text} className="btn-line min-w-24" data-confirm={confirm || undefined} data-testid="lyrics-clear">
            {confirm ? 'tap to clear' : 'clear'}
          </button>
        </div>
      </div>
    </div>
  )
}
