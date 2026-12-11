import { useEffect, useState, type KeyboardEvent, type PointerEvent } from 'react'

const BARS = 48
const cache = new Map<string, number[]>()

/** Peaks decoded from the preview MP3 (once, after first play). Null if the browser can't read it. */
async function decodePeaks(src: string): Promise<number[] | null> {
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
    const step = Math.floor(data.length / BARS)
    const out: number[] = []
    for (let i = 0; i < BARS; i++) {
      let max = 0
      for (let j = i * step; j < (i + 1) * step; j += 32) max = Math.max(max, Math.abs(data[j]))
      out.push(max)
    }
    const top = Math.max(...out) || 1
    const peaks = out.map((v) => v / top)
    cache.set(src, peaks)
    return peaks
  } catch {
    return null
  }
}

function resample(peaks: number[]): number[] {
  return Array.from({ length: BARS }, (_, i) => peaks[Math.floor((i / BARS) * peaks.length)] ?? 0)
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
 * Waveform scrubber. Real peaks come from the feed when it has them, otherwise from decoding the
 * preview once it has been played. Until then the bars sit flat: no made-up waveform.
 */
export default function Waveform({ src, title, peaks, active, progress, onSeek, className = 'h-10' }: Props) {
  const [decoded, setDecoded] = useState<number[] | null>(peaks ? resample(peaks) : (cache.get(src) ?? null))

  useEffect(() => {
    if (decoded || !active) return
    let alive = true
    decodePeaks(src).then((p) => {
      if (alive && p) setDecoded(p)
    })
    return () => {
      alive = false
    }
  }, [active, decoded, src])

  // flat until real peaks exist: never a made-up waveform
  const bars = decoded ?? Array.from({ length: BARS }, () => 0.14)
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
      className={`flex cursor-pointer touch-none items-center gap-[2px] ${className}`}
    >
      {bars.map((v, i) => (
        <span
          key={i}
          aria-hidden="true"
          className={`block min-w-px flex-1 rounded-full ${i / BARS < played ? 'bg-bone' : 'bg-dim/35'}`}
          style={{ height: `${Math.max(8, v * 100)}%` }}
        />
      ))}
    </div>
  )
}
