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
// YouTube draws its own center chrome over the clip: a play/pause bezel when playback starts, stops or
// jumps (our commands, our seeks, or its own: Chrome pausing an off-screen muted video, a stall), and
// it can sit there on a frozen frame. None of it may reach the screen, so the clip is only shown while
// it is provably, steadily playing, and the cover is back the moment that stops being true:
//  - hidden instantly on any sign of trouble: a state other than playing, a time jump, or the clip
//    time simply not advancing (YouTube only reports what changed, so a freeze can be silent)
//  - shown only after HOLD ms of uninterrupted, advancing playback, counted from the first update
//    AFTER the last disturbance and the last command we sent (not from when it was sent)
//  - the loop wrap (a seek) happens behind the cover: a short fade to the cover just before the
//    window ends, seek, then the clip fades back once it has proven steady again
//  - no redundant commands: autoplay starts it; play/pause only when the state says it is needed
const HOLD = 1500
const FADE = 200 // ms: the wrap's fade to the cover, before its seek
const LEAD = 0.15 // s before the window ends to start that fade (plus one update gap)
const KICK = 1500 // ms between our own play/pause commands
const ORIGIN = 'https://www.youtube-nocookie.com'

function quiet() {
  if (typeof window === 'undefined') return true
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return true
  const c = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection
  return !!c?.saveData || c?.effectiveType === '2g' || c?.effectiveType === 'slow-2g'
}

type Info = { currentTime?: number; duration?: number; playerState?: number }

export default function LoopCover({ id, cover, title, start, end, className = 'aspect-square w-full', children }: Props) {
  const [active, setActive] = useState(false)
  const [near, setNear] = useState(false) // close to the viewport: mount the player
  const [live, setLive] = useState(false) // the loop is playing inside its window: show it
  const box = useRef<HTMLButtonElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const seen = useRef(false) // on (or near) screen now
  const shown = useRef(false) // the clip is visible (mirrors `live`, but synchronous)
  const lastCmd = useRef(0) // performance.now() of the last command of any kind (seeks included)
  const [still] = useState(quiet)

  const send = (func: string, args: unknown[] = []) => {
    lastCmd.current = performance.now()
    frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args, id, channel: 'widget' }), ORIGIN)
  }
  // show / hide the clip. Hiding is instant (unless `soft`: the wrap's planned fade) and written
  // straight to the DOM, so it has taken effect before anything else happens.
  const show = (v: boolean, soft = false) => {
    if (v === shown.current) return
    shown.current = v
    const el = box.current
    if (el) {
      if (soft) {
        el.setAttribute('data-soft', '')
        window.setTimeout(() => el.removeAttribute('data-soft'), FADE + 50)
      }
      if (v) el.setAttribute('data-live', '')
      else el.removeAttribute('data-live')
    }
    setLive(v)
  }
  // send once the hidden frame has painted (or right away in a background tab, where nothing paints)
  const behind = (fn: () => void) => {
    if (document.hidden) return fn()
    let done = false
    const go = () => {
      if (!done) (done = true), fn()
    }
    requestAnimationFrame(() => requestAnimationFrame(go))
    window.setTimeout(go, 120)
  }

  // mount when near the viewport. Leaving it, or the tab going to the background: cover at once
  // (the loop below pauses it); coming back, the clip has to prove itself again
  useEffect(() => {
    const el = box.current
    if (!el || still || active) return
    const io = new IntersectionObserver(
      ([e]) => {
        seen.current = e.isIntersecting
        if (e.isIntersecting) setNear(true)
        else show(false)
      },
      { rootMargin: '200px 0px' },
    )
    io.observe(el)
    const vis = () => document.hidden && show(false)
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
    let dead = false // embed error: the cover for good
    // updates arrive partial (only what changed): keep the latest of each
    let st = -1
    let t = -1
    let lastAdv = 0 // when the clip time last moved forward
    let gap = 250 // ms between time updates while playing (measured)
    let dev = 60 // and how much that varies
    let late = 0 // timer: the next time update is overdue
    let runFrom = 0 // when uninterrupted playback began after the last disturbance (0: not yet)
    let wrapping = false
    let wrapAt = 0
    let lastKick = 0
    let kicks = 0 // play attempts since it last played (blocked autoplay, iOS low power): give up after 3
    const born = performance.now()
    const want = () => seen.current && !document.hidden
    // anything that can bring up YouTube's chrome: cover now, prove steady playback again
    const disturb = () => {
      runFrom = 0
      show(false)
    }
    const kick = (func: 'playVideo' | 'pauseVideo') => {
      const now = performance.now()
      if (now - lastKick < KICK) return
      lastKick = now
      disturb()
      behind(() => send(func))
    }
    const seek = (soft: boolean) => {
      wrapping = true
      wrapAt = performance.now()
      runFrom = 0
      if (soft && shown.current) {
        show(false, true)
        window.setTimeout(() => send('seekTo', [a, true]), FADE + 20)
      } else {
        show(false)
        behind(() => send('seekTo', [a, true]))
      }
    }
    const reveal = (now: number) => {
      if (shown.current || dead || !ready || wrapping || st !== 1 || !runFrom || !want()) return
      if (now - runFrom < HOLD || now - lastCmd.current < HOLD) return
      if (now - lastAdv > gap * 1.5 + 100) return
      if (t < a - 0.05 || t > b - 1) return // in its window, and not about to wrap
      show(true)
    }
    const onMsg = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || typeof e.data !== 'string') return
      let m: { event?: string; info?: Info | number | null }
      try {
        m = JSON.parse(e.data)
      } catch {
        return
      }
      if (m.event === 'onError') {
        dead = true
        return show(false)
      }
      let info: Info
      if (m.event === 'onStateChange' && typeof m.info === 'number') info = { playerState: m.info }
      else if ((m.event === 'infoDelivery' || m.event === 'initialDelivery') && m.info && typeof m.info === 'object') info = m.info
      else return
      const now = performance.now()
      const { currentTime: nt, duration: d, playerState: ns } = info
      if (typeof ns === 'number' && ns !== st) {
        st = ns
        if (st === 1 && lastAdv && performance.now() - lastAdv < 1000) kicks = 0
        if (st !== 1) disturb() // paused, buffering, ended, cued, unstarted: the cover, at once
      }
      if (typeof nt === 'number') {
        if (t >= 0 && nt > t) {
          const dw = lastAdv ? now - lastAdv : 0
          if (dw && nt - t > dw / 1000 + 0.6) disturb() // jumped forward (a seek)
          else if (dw && dw < 2000 && dw / 1000 - (nt - t) > 0.15) disturb() // fell behind the clock: stalling
          else {
            if (st === 1 && dw > 0 && dw < 2000) {
              dev = dev * 0.8 + Math.abs(dw - gap) * 0.2
              gap = gap * 0.8 + dw * 0.2
            }
            if (st === 1 && !runFrom) runFrom = now
          }
          lastAdv = now
          // the watchdog: if the next update is late, the frame froze (maybe under a pause icon,
          // and YouTube reports nothing for a silent stop). Cover, without waiting for a state.
          window.clearTimeout(late)
          late = window.setTimeout(disturb, gap + Math.max(60, dev * 2.5))
        } else if (t >= 0 && nt < t - 0.05) {
          disturb() // jumped back (our wrap, or YouTube's own)
          lastAdv = now
        }
        t = nt
        if (wrapping && t >= a - 0.5 && t < b - 1) wrapping = false
      }
      if (!ready && d && d > 0) {
        // no trim set: a stretch from a bit past a third in, clear of titles and credits
        if (a < 0) a = Math.max(0, Math.min(d - LEN, Math.round(d * 0.35)))
        if (b <= a) b = Math.min(d, a + LEN)
        b = Math.min(b, d - 0.4) // wrap before the end: the end screen never shows
        ready = true
      }
      if (!ready || dead) return
      if (!wrapping && t >= 0 && (st === 0 || t < a - 0.3 || t >= b - LEAD - gap / 1000)) return seek(t >= b - 2)
      reveal(now)
    }
    // the watchdog + the only place play/pause is decided
    const tick = window.setInterval(() => {
      const now = performance.now()
      if (shown.current && now - lastAdv > gap * 2 + 200) disturb() // backstop for the watchdog
      if (wrapping && now - wrapAt > 3000) wrapping = false // the seek never landed: try again
      if (!ready || dead) return
      if (want()) {
        // stopped, never started, or "playing" with the time stuck (a stale state): play, behind the cover
        const stuck = st === 1 && lastAdv > 0 && now - lastAdv > 2500
        const stopped = st === 2 || st === 5 || st === 0 || stuck || (st === -1 && now - born > 3000)
        if (stopped && kicks < 3 && now - lastKick >= KICK) kicks++, kick('playVideo')
      } else if (st === 1 || st === 3) kick('pauseVideo')
      reveal(now)
    }, 100)
    window.addEventListener('message', onMsg)
    return () => {
      window.removeEventListener('message', onMsg)
      window.clearInterval(tick)
      window.clearTimeout(late)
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
