import { useEffect, useRef, useState, type ReactNode } from 'react'

/**
 * A release square that loops a muted stretch of its YouTube video, cropped to fill the square.
 * Tap = the full video with sound (the normal player). The cover stays underneath and is all you
 * see until the clip is actually playing inside its window, and whenever it can't play: reduced
 * motion, data saver, a blocked autoplay (iOS low power), an embed error.
 *
 * Driven over YouTube's iframe postMessage protocol (what their iframe_api script does), so no
 * extra script: "listening" subscribes to state/time updates; commands are seekTo/playVideo/pause.
 */
type Props = {
  id: string
  cover: string
  title: string
  start: number | null
  end: number | null
  /** sizing: a square by default; phones pass a cinematic tile that fills its slot */
  className?: string
  /** drawn over the clip (title / artist on phones), above the grain, gone with the full player */
  children?: ReactNode
}

const LEN = 12 // seconds looped when admin sets no end
// YouTube draws its own center chrome over the clip: a play/pause "bezel" after every play or pause
// command (it scales up and fades over ~0.5s) and a spinner while buffering. None of it may ever reach
// the screen, so: play/pause is only ever sent while the clip is hidden (the cover shows), the clip
// is revealed only once it has played steadily AND the last such command is QUIET ms old, and any
// buffering hides it within STALL ms.
const QUIET = 1000
const STALL = 250
const ORIGIN = 'https://www.youtube-nocookie.com'

function quiet() {
  if (typeof window === 'undefined') return true
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return true
  const c = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection
  return !!c?.saveData || c?.effectiveType === '2g' || c?.effectiveType === 'slow-2g'
}

export default function LoopCover({ id, cover, title, start, end, className = 'aspect-square w-full', children }: Props) {
  const [active, setActive] = useState(false)
  const [near, setNear] = useState(false) // close to the viewport: mount the player
  const [live, setLive] = useState(false) // the loop is playing inside its window: show it
  const box = useRef<HTMLButtonElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const seen = useRef(false) // on screen now
  const shown = useRef(false) // the clip is visible (mirrors `live`, but synchronous)
  const lastCmd = useRef(0) // Date.now() of the last play/pause command
  const [still] = useState(quiet)

  const send = (func: string, args: unknown[] = []) => {
    if (func === 'playVideo' || func === 'pauseVideo') lastCmd.current = Date.now()
    frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args, id, channel: 'widget' }), ORIGIN)
  }
  // show / hide the clip. Hiding is instant and written straight to the DOM (no fade, no waiting for
  // React), so it has already taken effect when the next command reaches YouTube.
  const show = (v: boolean) => {
    if (v === shown.current) return
    shown.current = v
    if (v) box.current?.setAttribute('data-live', '')
    else box.current?.removeAttribute('data-live')
    setLive(v)
  }
  // play/pause only behind the cover: hide first, send once that frame has painted (or right away in
  // a background tab, where nothing paints)
  const toggle = (func: 'playVideo' | 'pauseVideo') => {
    show(false)
    if (document.hidden) return send(func)
    let done = false
    const go = () => {
      if (!done) (done = true), send(func)
    }
    requestAnimationFrame(() => requestAnimationFrame(go))
    window.setTimeout(go, 120)
  }

  // mount when near the viewport; play only while on screen and the tab is visible
  useEffect(() => {
    const el = box.current
    if (!el || still || active) return
    const io = new IntersectionObserver(
      ([e]) => {
        seen.current = e.isIntersecting
        if (e.isIntersecting) setNear(true)
        toggle(seen.current && !document.hidden ? 'playVideo' : 'pauseVideo')
      },
      { rootMargin: '200px 0px' },
    )
    io.observe(el)
    const vis = () => toggle(seen.current && !document.hidden ? 'playVideo' : 'pauseVideo')
    document.addEventListener('visibilitychange', vis)
    return () => {
      io.disconnect()
      document.removeEventListener('visibilitychange', vis)
    }
  }, [still, active])

  // the loop: hold the clip inside [a, b); its window is known once the duration arrives
  useEffect(() => {
    if (!near || still || active) return
    let a = start ?? -1
    let b = end ?? -1
    let ready = false
    // updates arrive partial (time in one, state in another): keep the latest of each
    let st = -1
    let t = -1
    let steady: number | null = null // clip time when steady in-window playback began
    let stall = 0 // timer: buffering that outlasts STALL hides the clip (the spinner never shows)
    const onMsg = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || typeof e.data !== 'string') return
      let m: { event?: string; info?: { currentTime?: number; duration?: number; playerState?: number } | number }
      try {
        m = JSON.parse(e.data)
      } catch {
        return
      }
      if (m.event === 'onError') return show(false)
      if (m.event !== 'infoDelivery' || !m.info || typeof m.info !== 'object') return
      const { currentTime, duration: d, playerState } = m.info
      if (typeof currentTime === 'number') t = currentTime
      if (typeof playerState === 'number') {
        if (playerState === 3 && st !== 3) {
          window.clearTimeout(stall)
          stall = window.setTimeout(() => st === 3 && show(false), STALL)
        } else if (playerState !== 3) window.clearTimeout(stall)
        st = playerState
      }
      if (!ready && d && d > 0) {
        // no trim set: a stretch from a bit past a third in, clear of titles and credits
        if (a < 0) a = Math.max(0, Math.min(d - LEN, Math.round(d * 0.35)))
        if (b <= a) b = Math.min(d, a + LEN)
        b = Math.min(b, d - 0.4) // wrap before the end: the end screen never shows
        ready = true
        send('seekTo', [a, true])
        if (seen.current && !document.hidden && st !== 1) toggle('playVideo')
        return
      }
      if (!ready) return
      if (st === 0 || t >= b) {
        // a wrap: seek only. Already playing: no play command (that would draw YouTube's play
        // bezel over the visible clip), so no cover flash either. Ended or paused at the edge:
        // play behind the cover.
        send('seekTo', [a, true])
        if (st !== 1) toggle('playVideo')
        return
      }
      const inWindow = t >= a - 0.05 && t < b + 0.3
      if (st === 1 && inWindow) {
        // reveal only after real, steady playback (the first frames can be black) and once the
        // last play/pause bezel has long faded, and only while on screen
        if (steady === null || t < steady) steady = t
        if (t - steady >= 0.35 && Date.now() - lastCmd.current >= QUIET && seen.current && !document.hidden) show(true)
      } else if (st === 3) {
        steady = null // after buffering, prove steady playback again before any reveal
      } else if (st === 2 || st === -1 || st === 5) {
        steady = null
        show(false) // paused / not started: back to the cover (no pause icon, no end screen)
      }
    }
    window.addEventListener('message', onMsg)
    return () => {
      window.removeEventListener('message', onMsg)
      window.clearTimeout(stall)
    }
  }, [near, still, active, start, end])

  // the player renders at 1280x720 and is scaled to overscan the box by 30% on whichever side needs
  // more (a square: its height; a wide phone tile: maybe its width): YouTube's chrome is fixed-size
  // inside the player, so it shrinks with it and falls outside the crop
  useEffect(() => {
    const el = box.current
    if (!el || still || active) return
    const ro = new ResizeObserver(([e]) =>
      el.style.setProperty('--loop-k', String(Math.max((e.contentRect.height * 1.3) / 720, (e.contentRect.width * 1.3) / 1280))),
    )
    ro.observe(el)
    return () => ro.disconnect()
  }, [still, active])

  // subscribe to updates once the embed has loaded (retry: the player script boots after onload)
  const listen = () => {
    let n = 0
    const tick = () => {
      frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id, channel: 'widget' }), ORIGIN)
      if (++n < 6) window.setTimeout(tick, 400)
    }
    tick()
  }

  if (active) {
    return (
      <div className={`frame clean bg-black ${className}`}>
        <iframe
          src={`${ORIGIN}/embed/${id}?autoplay=1&rel=0`}
          title={`${title} (YouTube)`}
          className="h-full w-full"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          referrerPolicy="strict-origin-when-cross-origin"
          allowFullScreen
        />
      </div>
    )
  }

  const params = new URLSearchParams({
    autoplay: '1',
    mute: '1',
    controls: '0',
    playsinline: '1',
    disablekb: '1',
    fs: '0',
    rel: '0',
    iv_load_policy: '3',
    enablejsapi: '1',
    origin: typeof window === 'undefined' ? '' : window.location.origin,
  })
  if (start !== null) params.set('start', String(Math.floor(start)))

  return (
    <button ref={box} type="button" onClick={() => setActive(true)} aria-label={`play ${title} with sound`} className={`loop-cover frame clean group block ${className}`} data-live={live || undefined}>
      {cover ? <img draggable={false} src={cover} alt="" width={1080} height={1080} loading="lazy" className="h-full w-full object-cover" /> : null}
      {near && !still && (
        <iframe
          ref={frame}
          src={`${ORIGIN}/embed/${id}?${params}`}
          title=""
          aria-hidden="true"
          tabIndex={-1}
          loading="lazy"
          allow="autoplay; encrypted-media"
          referrerPolicy="strict-origin-when-cross-origin"
          onLoad={listen}
          className="loop-cover-video"
        />
      )}
      {children}
      <span className="loop-cover-btn" aria-hidden="true">
        <svg width="8" height="9" viewBox="0 0 20 22" fill="currentColor">
          <path d="M0 0 20 11 0 22Z" />
        </svg>
        listen
      </span>
    </button>
  )
}

/** "1:05", "65", "65.5" -> seconds; empty or unreadable -> null. */
export function seconds(v: string): number | null {
  const s = v.trim()
  if (!s) return null
  const m = s.match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/)
  if (!m) return null
  return (m[1] ? Number(m[1]) * 60 : 0) + Number(m[2])
}
