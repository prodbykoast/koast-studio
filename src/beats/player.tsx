import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { playUrls } from './audio.ts'
import type { Beat } from './feed.ts'

// One shared <audio> for the whole grid: starting a beat stops the previous one.
type PlayerState = {
  current: string | null
  beat: Beat | null
  playing: boolean
  progress: number // 0..1
  toggle: (beat: Beat) => void
  seek: (beat: Beat, ratio: number) => void
}

const PlayerContext = createContext<PlayerState | null>(null)

export function usePlayer() {
  const ctx = useContext(PlayerContext)
  if (!ctx) throw new Error('usePlayer outside BeatPlayerProvider')
  return ctx
}

export function BeatPlayerProvider({ children }: { children: ReactNode }) {
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const [beat, setBeat] = useState<Beat | null>(null)
  const current = beat?.id ?? null
  const [playing, setPlaying] = useState(false)
  const [progress, setProgress] = useState(0)

  useEffect(() => {
    const a = new Audio()
    a.preload = 'none'
    audioRef.current = a
    let raf = 0
    const tick = () => {
      if (a.duration > 0) setProgress(a.currentTime / a.duration)
      raf = requestAnimationFrame(tick)
    }
    const onPlay = () => {
      setPlaying(true)
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(tick)
    }
    const onPause = () => {
      setPlaying(false)
      cancelAnimationFrame(raf)
    }
    // our preview route failed (not deployed, upstream down): the BeatStars URL, once
    const onError = () => {
      const next = a.dataset.fallback
      if (next && a.src !== next) {
        a.dataset.fallback = ''
        a.src = next
        a.play().catch(() => setPlaying(false))
        return
      }
      onPause()
    }
    const onEnded = () => {
      setPlaying(false)
      setProgress(0)
      cancelAnimationFrame(raf)
    }
    a.addEventListener('play', onPlay)
    a.addEventListener('pause', onPause)
    a.addEventListener('ended', onEnded)
    a.addEventListener('error', onError)
    return () => {
      cancelAnimationFrame(raf)
      a.pause()
      a.removeAttribute('src')
      a.removeEventListener('play', onPlay)
      a.removeEventListener('pause', onPause)
      a.removeEventListener('ended', onEnded)
      a.removeEventListener('error', onError)
      audioRef.current = null
    }
  }, [])

  const load = useCallback(
    (next: Beat) => {
      const a = audioRef.current
      if (!a) return null
      if (current !== next.id) {
        const [first, second] = playUrls(next)
        a.dataset.fallback = second ?? ''
        a.src = first
        setBeat(next)
        setProgress(0)
      }
      return a
    },
    [current],
  )

  const toggle = useCallback(
    (next: Beat) => {
      const a = load(next)
      if (!a) return
      if (current === next.id && !a.paused) a.pause()
      else a.play().catch(() => setPlaying(false))
    },
    [current, load],
  )

  const seek = useCallback(
    (next: Beat, ratio: number) => {
      const a = load(next)
      if (!a) return
      const apply = () => {
        if (a.duration > 0) {
          a.currentTime = ratio * a.duration
          setProgress(ratio)
        }
      }
      if (a.readyState >= 1) apply()
      else a.addEventListener('loadedmetadata', apply, { once: true })
      if (a.paused) a.play().catch(() => setPlaying(false))
    },
    [load],
  )

  const value = useMemo(() => ({ current, beat, playing, progress, toggle, seek }), [current, beat, playing, progress, toggle, seek])
  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>
}
