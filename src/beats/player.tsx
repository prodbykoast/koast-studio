import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import { playUrls } from './audio.ts'
import { audioEngine, type Track } from './engine.ts'
import type { Beat } from './feed.ts'
import { splitTitle } from './format.ts'

/**
 * Site-wide player state over the one audio engine (src/beats/engine.ts). Mounted once in the
 * layout, so a beat keeps playing across every page and nothing restarts on navigation.
 */
type PlayerState = {
  current: string | null
  beat: Beat | null
  /** the playing beat's own page */
  href: string | null
  playing: boolean
  progress: number // 0..1
  looping: boolean
  toggle: (beat: Beat, href?: string) => void
  seek: (beat: Beat, ratio: number, href?: string) => void
  /** this beat is now the one loaded (the beat page's deck plays through here too) */
  claim: (beat: Beat, href?: string) => void
  close: () => void
}

const PlayerContext = createContext<PlayerState | null>(null)

export function usePlayer() {
  const ctx = useContext(PlayerContext)
  if (!ctx) throw new Error('usePlayer outside PlayerProvider')
  return ctx
}

export const trackOf = (b: Beat): Track => ({ id: b.id, urls: playUrls(b), bpm: b.bpm })

/** Re-render on engine changes (play, pause, track, loop). Positions are read per frame elsewhere. */
export function useEngine() {
  const engine = audioEngine()
  const [tick, setTick] = useState(0)
  useEffect(() => engine.subscribe(() => setTick((n) => n + 1)), [engine])
  return { engine, tick }
}

/** True while the engine plays, without re-rendering on every engine event. */
export const usePlayingFlag = () => {
  const engine = audioEngine()
  return useSyncExternalStore(
    (fn) => engine.subscribe(fn),
    () => engine.playing,
    () => false,
  )
}
const useTrackId = () => {
  const engine = audioEngine()
  return useSyncExternalStore(
    (fn) => engine.subscribe(fn),
    () => engine.track?.id ?? null,
    () => null,
  )
}

/** What space starts when nothing is loaded yet: the beat page's own deck registers here. */
let spaceDefault: (() => void) | null = null
export function setSpaceDefault(fn: (() => void) | null) {
  spaceDefault = fn
}
/** Play/pause exactly as space does: the loaded track, else what this page offers (the beat's deck). */
export function playPause() {
  const engine = audioEngine()
  if (engine.track) engine.toggle()
  else spaceDefault?.()
}

// keys typed into these (or pressed while they have focus) are theirs, never play/pause
// only text entry (and form fields space toggles) keeps space; a focused link or button does not,
// or space on a just-tapped row would scroll the page (links) instead of play/pause
const OWNS_SPACE = 'input, textarea, select, iframe, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="searchbox"], [role="combobox"]'

export function PlayerProvider({ children }: { children: ReactNode }) {
  const engine = audioEngine()
  const [beat, setBeat] = useState<Beat | null>(null)
  const [href, setHref] = useState<string | null>(null)
  const playing = usePlayingFlag()
  const trackId = useTrackId()
  const [progress, setProgress] = useState(0)
  const [looping, setLooping] = useState(false)
  const current = trackId && beat?.id === trackId ? trackId : null

  // engine closed (or switched by someone holding a stale beat): forget the beat
  useEffect(() => {
    if (!trackId) setBeat(null)
  }, [trackId])

  // playhead for the bars: read the engine each frame while playing
  useEffect(() => {
    const read = () => {
      const d = engine.duration()
      setProgress(d > 0 ? Math.min(1, engine.position() / d) : 0)
      setLooping(!!engine.loop())
    }
    read()
    if (!playing) return engine.subscribe(read)
    let raf = 0
    const tick = () => {
      read()
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, engine])

  const claim = useCallback((b: Beat, h?: string) => {
    setBeat((prev) => (prev?.id === b.id && prev === b ? prev : b))
    if (h) setHref(h)
  }, [])

  const toggle = useCallback(
    (b: Beat, h?: string) => {
      claim(b, h)
      if (engine.track?.id === b.id) engine.toggle()
      else engine.play(trackOf(b), { from: 0 })
    },
    [engine, claim],
  )

  const seek = useCallback(
    (b: Beat, ratio: number, h?: string) => {
      claim(b, h)
      if (engine.track?.id !== b.id) engine.play(trackOf(b), { from: 0 })
      engine.seekRatio(ratio)
      if (!engine.playing) engine.play()
    },
    [engine, claim],
  )

  const close = useCallback(() => {
    engine.close()
    setBeat(null)
    setHref(null)
  }, [engine])

  // space = play/pause, anywhere on the site (keyboards). Never while typing, never under an open
  // dialog; whenever it plays or pauses, the page doesn't scroll and a focused button doesn't also fire.
  useEffect(() => {
    let ate = false
    const isSpace = (e: KeyboardEvent) => e.code === 'Space' || e.key === ' '
    const onKey = (e: KeyboardEvent) => {
      if (!isSpace(e)) return
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      const t = e.target instanceof Element ? e.target : null
      if (t?.closest(OWNS_SPACE) || document.querySelector('[aria-modal="true"]')) return
      if (!engine.track && !spaceDefault) return
      e.preventDefault()
      ate = true
      if (e.repeat) return
      if (engine.track) engine.toggle()
      else spaceDefault?.()
    }
    // buttons activate on keyup: swallow that half too
    const onUp = (e: KeyboardEvent) => {
      if (!isSpace(e) || !ate) return
      ate = false
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onUp)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keyup', onUp)
    }
  }, [engine])

  // lock screen / headphone controls
  useEffect(() => {
    const ms = 'mediaSession' in navigator ? navigator.mediaSession : null
    if (!ms) return
    if (!beat) {
      ms.metadata = null
      return
    }
    const { name } = splitTitle(beat.title)
    try {
      ms.metadata = new MediaMetadata({ title: name, artist: 'koast', artwork: beat.artwork ? [{ src: beat.artwork, sizes: '500x500' }] : [] })
      ms.setActionHandler('play', () => engine.play())
      ms.setActionHandler('pause', () => engine.pause())
      ms.setActionHandler('stop', () => close())
    } catch {
      // older browsers: no media session actions
    }
  }, [beat, engine, close])

  const value = useMemo(
    () => ({ current, beat: current ? beat : null, href: current ? href : null, playing: !!current && playing, progress: current ? progress : 0, looping: !!current && looping, toggle, seek, claim, close }),
    [current, beat, href, playing, progress, looping, toggle, seek, claim, close],
  )
  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>
}
