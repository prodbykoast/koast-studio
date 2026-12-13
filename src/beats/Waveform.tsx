import { useEffect, useState, type KeyboardEvent, type PointerEvent } from 'react'
import DeckWave from './loop/DeckWave.tsx'

const POINTS = 1024
const cache = new Map<string, Float32Array>()

/** Real waveform decoded from the preview MP3 (once, after first play): POINTS of interleaved
 *  [peak, rms], the same shape the beat page draws. Null if the browser can't read it. */
async function decodeWave(src: string): Promise<Float32Array | null> {
  if (cache.has(src)) return cache.get(src)!
  try {
    const res = await fetch(src)
    if (!res.ok) return null
    const buf = await res.arrayBuffer()
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    const ctx = new Ctx()
    const audio = await ctx.decodeAudioData(buf)
    ctx.close()
    const data = audio.getChannelData(0)
    const step = Math.max(1, Math.floor(data.length / POINTS))
    const out = new Float32Array(POINTS * 2)
    let top = 0
    for (let i = 0; i < POINTS; i++) {
      let pk = 0, sq = 0, n = 0
      for (let j = i * step; j < (i + 1) * step && j < data.length; j += 4) {
        const v = Math.abs(data[j])
        if (v > pk) pk = v
        sq += v * v
        n++
      }
      out[i * 2] = pk
      out[i * 2 + 1] = n ? Math.sqrt(sq / n) : 0
      if (pk > top) top = pk
    }
    if (top > 0) for (let i = 0; i < out.length; i++) out[i] /= top
    cache.set(src, out)
    return out
  } catch {
    return null
  }
}

type Props = {
  src: string
  title: string
  peaks: number[] | null
  active: boolean
  progress: number
  onSeek: (ratio: number) => void
  className?: string
}

/**
 * Waveform scrubber, drawn like the beat page: thin mirrored bars at device resolution, played part
 * cream, the rest dim. Real peaks from the feed when it has them, otherwise decoded from the preview
 * once it has been played. Until then a flat hairline: never a made-up waveform.
 */
export default function Waveform({ src, title, peaks, active, progress, onSeek, className = 'h-10' }: Props) {
  const [wave, setWave] = useState<Float32Array | null>(() => cache.get(src) ?? null)

  useEffect(() => {
    if (wave || !active) return
    let alive = true
    decodeWave(src).then((w) => {
      if (alive && w) setWave(w)
    })
    return () => {
      alive = false
    }
  }, [active, wave, src])

  const played = active ? progress : 0

  const onPointer = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    onSeek(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)))
  }
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowRight') onSeek(Math.min(1, played + 0.05))
    else if (e.key === 'ArrowLeft') onSeek(Math.max(0, played - 0.05))
    else return
    e.preventDefault()
  }

  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={`seek ${title}`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(played * 100)}
      onPointerDown={onPointer}
      onKeyDown={onKey}
      data-testid="row-wave"
      className={`relative cursor-pointer touch-none ${className}`}
    >
      <DeckWave wave={wave} peaks={wave ? null : peaks} total={0} ticks={null} lit={played > 0 ? [0, played * 100] : null} bare />
    </div>
  )
}
