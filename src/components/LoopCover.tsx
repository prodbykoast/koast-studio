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
  /** false: this copy isn't the one on screen (the other layout's): cover only, no player */
  loop?: boolean
}

const LEN = 12 // seconds looped when admin sets no end
// YouTube draws its own center chrome over the clip (a pause icon when playback stops, a bezel on
// commands), and a player can freeze without saying so. So the cover is the default, safe state and
// the clip is shown only while it is PROVEN to be playing:
//  - proof: consecutive time reports, each advancing at real-time rate against the wall clock, for
//    PROOF ms (at least MIN_GOOD reports), all received after QUIET ms of no commands
//  - any doubt (a non-playing state, a report off the clock, a jump, a late report) hides it at once
//  - we never pause: leaving the screen unmounts the player, coming back mounts a fresh one, so no
//    pause command (and no pause icon) ever comes from us. Play is sent at most MAX_PLAYS times per
//    tile per visit, only when autoplay didn't start it.
//  - a tile that keeps failing gives up for the visit: player unmounted, cover + listen, nothing
//    left that could freeze on screen
//  - the loop wrap seeks behind the cover (a short planned fade), then proves itself again
const PROOF = 2000
const MIN_GOOD = 5
const QUIET = 2000
const MAX_PLAYS = 2
const PATIENCE = 8000 // ms to prove steady playback once it is wanted, before that try counts as a miss
const MISSES = 2 // misses in a row (never proven) before giving up
const STRIKES = 2 // times it had to be pulled while visible before giving up
const FADE = 200 // ms: the wrap's fade to the cover, before its seek
const LEAD = 0.15 // s before the window ends to start that fade (plus one report gap)
const ORIGIN = 'https://www.youtube-nocookie.com'

function quiet() {
  if (typeof window === 'undefined') return true
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return true
  const c = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection
  return !!c?.saveData || c?.effectiveType === '2g' || c?.effectiveType === 'slow-2g'
}

type Info = { currentTime?: number; duration?: number; playerState?: number }

export default function LoopCover({ id, cover, title, start, end, className = 'aspect-square w-full', loop = true, children }: Props) {
  const [active, setActive] = useState(false)
  const [near, setNear] = useState(false) // on or close to the screen: mount the player
  const [live, setLive] = useState(false) // proven playing: show it
  const [gaveUp, setGaveUp] = useState(false) // this tile can't play cleanly: cover for the visit
  const box = useRef<HTMLButtonElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const seen = useRef(false)
  const shown = useRef(false) // the clip is visible (mirrors `live`, but synchronous)
  const lastCmd = useRef(0) // performance.now() of the last command (seeks included)
  const plays = useRef(0) // play commands sent, per visit (never reset)
  const strikes = useRef(0) // pulled while visible, per visit (never reset)
  const misses = useRef(0) // tries that never proved, in a row
  const [quietMode] = useState(quiet)
  const still = quietMode || !loop || gaveUp

  const send = (func: string, args: unknown[] = []) => {
    lastCmd.current = performance.now()
    frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args, id, channel: 'widget' }), ORIGIN)
  }
  // show / hide the clip, written straight to the DOM so it takes effect before anything else.
  // Hiding is instant, except the wrap's planned fade (`soft`)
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

  // the player exists only on (or near) the screen; leaving unmounts it (no pause command, ever)
  useEffect(() => {
    const el = box.current
    if (!el || still || active) return
    const io = new IntersectionObserver(
      ([e]) => {
        seen.current = e.isIntersecting
        if (!e.isIntersecting) show(false)
        setNear(e.isIntersecting)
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
    let st = -1 // updates arrive partial (only what changed): keep the latest of each
    let t = -1
    let lastAt = 0 // when the last time report arrived
    let gap = 250 // ms between time reports while playing (measured)
    let dev = 60 // and how much that varies
    let proofFrom = 0 // first good report of the current proof (0: none)
    let good = 0
    let wrapping = false
    let wrapAt = 0
    let needSince = 0 // hidden while wanted since (0: shown, or not wanted)
    let late = 0
    const born = performance.now()
    const want = () => seen.current && !document.hidden
    const giveUp = () => {
      show(false)
      setGaveUp(true) // unmounts the player
    }
    // doubt: back to the cover at once and start the proof over. Pulled while visible is a strike.
    const doubt = () => {
      proofFrom = 0
      good = 0
      window.clearTimeout(late)
      if (!shown.current) return
      show(false)
      if (++strikes.current >= STRIKES) giveUp()
    }
    const seek = () => {
      wrapping = true
      wrapAt = performance.now()
      proofFrom = 0
      good = 0
      window.clearTimeout(late)
      if (shown.current) {
        show(false, true) // planned: a short fade, the seek only once it's covered
        window.setTimeout(() => send('seekTo', [a, true]), FADE + 20)
      } else send('seekTo', [a, true])
    }
    const reveal = (now: number) => {
      if (shown.current || !ready || wrapping || st !== 1 || !proofFrom || !want()) return
      if (good < MIN_GOOD || now - proofFrom < PROOF || now - lastCmd.current < QUIET) return
      if (now - lastAt > gap + 100) return
      if (t < a - 0.05 || t > b - 1.5) return // in its window, and not about to wrap
      show(true)
      misses.current = 0
    }
    const onMsg = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || typeof e.data !== 'string') return
      let m: { event?: string; info?: Info | number | null }
      try {
        m = JSON.parse(e.data)
      } catch {
        return
      }
      if (m.event === 'onError') return giveUp()
      let info: Info
      if (m.event === 'onStateChange' && typeof m.info === 'number') info = { playerState: m.info }
      else if ((m.event === 'infoDelivery' || m.event === 'initialDelivery') && m.info && typeof m.info === 'object') info = m.info
      else return
      const now = performance.now()
      const { currentTime: nt, duration: d, playerState: ns } = info
      if (typeof ns === 'number' && ns !== st) {
        st = ns
        if (st !== 1) doubt() // paused, buffering, ended, cued, unstarted
      }
      if (typeof nt === 'number') {
        const dw = lastAt ? now - lastAt : 0
        const dc = t >= 0 ? nt - t : 0
        // advancing at real-time rate since the previous report?
        const onClock = st === 1 && dw >= 80 && dw <= 1500 && dc > 0 && Math.abs(dc * 1000 - dw) <= Math.max(120, dw * 0.25)
        if (onClock) {
          dev = dev * 0.8 + Math.abs(dw - gap) * 0.2
          gap = gap * 0.8 + dw * 0.2
          // only reports that arrive after the last command settled count toward the proof
          if (!proofFrom && now - lastCmd.current >= 400) (proofFrom = now), (good = 0)
          if (proofFrom) good++
          // the next report is due: if it's late, the frame may be frozen (maybe under a pause icon)
          window.clearTimeout(late)
          late = window.setTimeout(doubt, gap + Math.max(100, dev * 3))
        } else if (dw) doubt() // off the clock: a jump, a stall, a stale report
        lastAt = now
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
      if (!ready) return
      if (!wrapping && t >= 0 && (st === 0 || t < a - 0.3 || t >= b - LEAD - gap / 1000)) return seek()
      reveal(now)
    }
    const tick = window.setInterval(() => {
      const now = performance.now()
      if (shown.current && now - lastAt > gap * 2 + 200) doubt() // backstop for the late-report timer
      if (wrapping && now - wrapAt > 3000) wrapping = false // the seek never landed: let it retry
      if (!ready || !want() || shown.current) {
        needSince = 0
        return
      }
      // autoplay didn't start it (or something stopped it): play, behind the cover, a capped few times
      const stopped = st === 2 || st === 5 || st === 0 || (st === -1 && now - born > 3000)
      if (stopped && plays.current < MAX_PLAYS && now - lastCmd.current > 1500) {
        plays.current++
        send('playVideo')
      }
      // still not proven after PATIENCE: a miss. Too many in a row: give up on this tile
      if (!needSince) needSince = now
      else if (now - needSince > PATIENCE) {
        needSince = now
        if (++misses.current >= MISSES) return giveUp()
      }
      reveal(now)
    }, 150)
    window.addEventListener('message', onMsg)
    return () => {
      window.removeEventListener('message', onMsg)
      window.clearInterval(tick)
      window.clearTimeout(late)
      show(false)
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
