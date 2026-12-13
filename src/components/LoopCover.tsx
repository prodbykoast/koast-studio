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
  /** an uploaded mp4 to loop instead of the youtube clip (start / end then trim this file) */
  video?: string
}

const LEN = 12 // seconds looped when admin sets no end
// YouTube draws its own center chrome over the clip (a pause icon when playback stops, a bezel on
// commands), and a player can freeze without saying so. So the cover is the default, safe state and
// the clip is shown only while it is PROVEN to be playing:
//  - the cover is an opaque layer ABOVE the player. Masked = cover fully opaque, instantly; the
//    player itself never fades, so nothing YouTube draws can show through a half-transparent clip.
//    Revealing fades the cover out; any doubt during that fade snaps it back opaque.
//  - proof: consecutive time reports, each advancing at real-time rate against the wall clock, for
//    PROOF ms (at least MIN_GOOD reports), all received QUIET ms after the last disturbance of any
//    kind: our commands and seeks, every state change (autoplay starting included), any doubt
//  - any doubt (a non-playing state, a report off the clock, a jump, a late report) hides it at once
//  - we never pause: leaving the screen unmounts the player, coming back mounts a fresh one, so no
//    pause command (and no pause icon) ever comes from us. Play is sent at most MAX_PLAYS times per
//    tile per visit, only when autoplay didn't start it.
//  - a tile that keeps failing gives up for the visit: player unmounted, cover + listen, nothing
//    left that could freeze on screen
//  - every command (the wrap's seek included) is sent only after the opaque cover has painted
const PROOF = 2500
const MIN_GOOD = 6
const QUIET = 3000 // longer than YouTube's bezel / start icon lives
const MAX_PLAYS = 2
const PATIENCE = 8000 // ms to prove steady playback once it is wanted, before that try counts as a miss
const MISSES = 2 // misses in a row (never proven) before giving up
const STRIKES = 2 // times it had to be pulled while visible before giving up
const LEAD = 0.15 // s before the window ends to start that fade (plus one report gap)
const ORIGIN = 'https://www.youtube-nocookie.com'

function quiet() {
  if (typeof window === 'undefined') return true
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return true
  const c = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection
  return !!c?.saveData || c?.effectiveType === '2g' || c?.effectiveType === 'slow-2g'
}

type Info = { currentTime?: number; duration?: number; playerState?: number }

export default function LoopCover({ id, cover, title, start, end, className = 'aspect-square w-full', loop = true, video = '', children }: Props) {
  const [active, setActive] = useState(false)
  const [near, setNear] = useState(false) // on or close to the screen: mount the player
  const [live, setLive] = useState(false) // proven playing: show it
  const [gaveUp, setGaveUp] = useState(false) // this tile can't play cleanly: cover for the visit
  const box = useRef<HTMLButtonElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const vid = useRef<HTMLVideoElement>(null)
  const native = !!video // our own mp4: no youtube player at all
  const seen = useRef(false)
  const shown = useRef(false) // the clip is visible (mirrors `live`, but synchronous)
  const lastDist = useRef(0) // performance.now() of the last disturbance (commands, seeks, state changes, doubts)
  const plays = useRef(0) // play commands sent, per visit (never reset)
  const strikes = useRef(0) // pulled while visible, per visit (never reset)
  const misses = useRef(0) // tries that never proved, in a row
  const [quietMode] = useState(quiet)
  const still = quietMode || !loop || gaveUp

  const disturbed = () => (lastDist.current = performance.now())
  const post = (func: string, args: unknown[]) => {
    disturbed()
    frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args, id, channel: 'widget' }), ORIGIN)
  }
  // show / hide the clip by fading / snapping the cover above it, written straight to the DOM so it
  // takes effect before anything else. Hiding (cover opaque) is instant, no transition.
  const show = (v: boolean) => {
    if (v === shown.current) return
    shown.current = v
    if (v) box.current?.setAttribute('data-live', '')
    else box.current?.removeAttribute('data-live')
    setLive(v)
  }
  // every command: cover opaque first, then send once that frame has painted (two animation frames;
  // in a background tab nothing paints, so right away)
  const send = (func: string, args: unknown[] = []) => {
    show(false)
    disturbed()
    if (document.hidden) return post(func, args)
    let done = false
    const go = () => {
      if (!done) (done = true), post(func, args)
    }
    requestAnimationFrame(() => requestAnimationFrame(go))
    window.setTimeout(() => document.hidden && go(), 500) // went to the background meanwhile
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

  // our own mp4: a plain muted <video>, no player chrome exists, so pausing is safe. Shown once it is
  // really playing (a frame is up); the cover comes back if it stalls for more than a moment.
  useEffect(() => {
    const v = vid.current
    if (!near || still || active || !native || !v) return
    const a = Math.max(0, start ?? 0)
    let b = Infinity
    let wait = 0
    let raf = 0
    const want = () => seen.current && !document.hidden
    const sync = () => {
      if (want()) v.play().catch(() => {}) // blocked autoplay (iOS low power): the cover stays
      else {
        v.pause()
        show(false)
      }
    }
    const meta = () => {
      b = Math.min(end ?? Infinity, v.duration - 0.05)
      if (!(b > a + 0.5)) b = v.duration - 0.05 // a trim that doesn't fit the file: the whole file from a
      if (a > 0 && a < v.duration) v.currentTime = a
      sync()
    }
    // hold [a, b): back to a just before b, checked every frame for a tight loop
    const hold = () => {
      if (v.currentTime >= b || v.currentTime < a - 0.25) v.currentTime = a
      raf = requestAnimationFrame(hold)
    }
    const playing = () => {
      window.clearTimeout(wait)
      const up = () => want() && !v.paused && show(true)
      const rv = (v as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number }).requestVideoFrameCallback
      if (rv) rv.call(v, up)
      else window.setTimeout(up, 120)
    }
    const stalled = () => {
      window.clearTimeout(wait)
      wait = window.setTimeout(() => v.readyState < 3 && show(false), 400)
    }
    const failed = () => {
      show(false)
      setGaveUp(true)
    }
    const paused = () => show(false)
    v.addEventListener('loadedmetadata', meta)
    v.addEventListener('playing', playing)
    v.addEventListener('waiting', stalled)
    v.addEventListener('pause', paused)
    v.addEventListener('error', failed)
    document.addEventListener('visibilitychange', sync)
    if (v.readyState >= 1) meta()
    raf = requestAnimationFrame(hold)
    const io = window.setInterval(sync, 1000) // follows `seen` (set by the observer above)
    return () => {
      v.removeEventListener('loadedmetadata', meta)
      v.removeEventListener('playing', playing)
      v.removeEventListener('waiting', stalled)
      v.removeEventListener('error', failed)
      v.removeEventListener('pause', paused)
      document.removeEventListener('visibilitychange', sync)
      cancelAnimationFrame(raf)
      window.clearInterval(io)
      window.clearTimeout(wait)
      show(false)
    }
  }, [near, still, active, native, video, start, end])

  // the loop: hold the clip inside [a, b); its window is known once the duration arrives
  useEffect(() => {
    if (!near || still || active || native) return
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
    const born = disturbed() // a fresh player: its autoplay start is a disturbance too
    const want = () => seen.current && !document.hidden
    const giveUp = () => {
      show(false)
      setGaveUp(true) // unmounts the player
    }
    // doubt: back to the cover at once and start the proof over. Pulled while visible is a strike.
    const doubt = () => {
      proofFrom = 0
      good = 0
      disturbed()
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
      send('seekTo', [a, true]) // cover snaps opaque, the seek goes once that has painted
    }
    const reveal = (now: number) => {
      if (shown.current || !ready || wrapping || st !== 1 || !proofFrom || !want()) return
      if (good < MIN_GOOD || now - proofFrom < PROOF || now - lastDist.current < QUIET) return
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
        disturbed() // any state change (autoplay starting too) may draw YouTube's icon: wait it out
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
          // only reports that arrive after the last disturbance settled count toward the proof
          if (!proofFrom && now - lastDist.current >= 400) (proofFrom = now), (good = 0)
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
      if (stopped && plays.current < MAX_PLAYS && now - lastDist.current > 1500) {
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
  }, [near, still, active, native, start, end])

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
      {near && !still && native && (
        <video ref={vid} src={video} muted playsInline autoPlay preload="auto" aria-hidden="true" tabIndex={-1} disablePictureInPicture className="loop-cover-native" />
      )}
      {near && !still && !native && (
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
      {/* the cover: an opaque mask above the player, faded out only once the clip is proven */}
      {cover ? (
        <img draggable={false} src={cover} alt="" width={1080} height={1080} loading="lazy" className="loop-cover-mask h-full w-full object-cover" />
      ) : (
        <span className="loop-cover-mask bg-ink-3" aria-hidden="true" />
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
