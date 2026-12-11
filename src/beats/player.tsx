import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

// One shared <audio> for the whole grid: starting a beat stops the previous one.
type PlayerState = {
  current: string | null
  playing: boolean
  progress: number // 0..1
  toggle: (id: string, src: string) => void
  seek: (id: string, src: string, ratio: number) => void
}

const PlayerContext = createContext<PlayerState | null>(null)

export function usePlayer() {
  const ctx = useContext(PlayerContext)
  if (!ctx) throw new Error('usePlayer outside BeatPlayerProvider')
  return ctx
}

export function BeatPlayerProvider({ children }: { children: ReactNode }) {
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const [current, setCurrent] = useState<string | null>(null)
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
    const onEnded = () => {
      setPlaying(false)
      setProgress(0)
      cancelAnimationFrame(raf)
    }
    a.addEventListener('play', onPlay)
    a.addEventListener('pause', onPause)
    a.addEventListener('ended', onEnded)
    a.addEventListener('error', onPause)
    return () => {
      cancelAnimationFrame(raf)
      a.pause()
      a.removeAttribute('src')
      a.removeEventListener('play', onPlay)
      a.removeEventListener('pause', onPause)
      a.removeEventListener('ended', onEnded)
      a.removeEventListener('error', onPause)
      audioRef.current = null
    }
  }, [])

  const load = useCallback(
    (id: string, src: string) => {
      const a = audioRef.current
      if (!a) return null
      if (current !== id) {
        a.src = src
        setCurrent(id)
        setProgress(0)
      }
      return a
    },
    [current],
  )

  const toggle = useCallback(
    (id: string, src: string) => {
      const a = load(id, src)
      if (!a) return
      if (current === id && !a.paused) a.pause()
      else a.play().catch(() => setPlaying(false))
    },
    [current, load],
  )

  const seek = useCallback(
    (id: string, src: string, ratio: number) => {
      const a = load(id, src)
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

  const value = useMemo(() => ({ current, playing, progress, toggle, seek }), [current, playing, progress, toggle, seek])
  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>
}
