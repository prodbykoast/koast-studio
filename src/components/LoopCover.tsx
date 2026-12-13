import { useEffect, useRef, useState } from 'react'

/**
 * A release square that loops a muted stretch of its YouTube video, cropped to fill the square.
 * Tap = the full video with sound (the normal player). The cover stays underneath and is all you
 * see until the clip is actually playing inside its window, and whenever it can't play: reduced
 * motion, data saver, a blocked autoplay (iOS low power), an embed error.
 *
 * Driven over YouTube's iframe postMessage protocol (what their iframe_api script does), so no
 * extra script: "listening" subscribes to state/time updates; commands are seekTo/playVideo/pause.
 */
type Props = { id: string; cover: string; title: string; start: number | null; end: number | null }

const LEN = 12 // seconds looped when admin sets no end
const ORIGIN = 'https://www.youtube-nocookie.com'

function quiet() {
  if (typeof window === 'undefined') return true
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return true
  const c = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection
  return !!c?.saveData || c?.effectiveType === '2g' || c?.effectiveType === 'slow-2g'
}

export default function LoopCover({ id, cover, title, start, end }: Props) {
  const [active, setActive] = useState(false)
  const [near, setNear] = useState(false) // close to the viewport: mount the player
  const [live, setLive] = useState(false) // the loop is playing inside its window: show it
  const box = useRef<HTMLButtonElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const seen = useRef(false) // on screen now
  const [still] = useState(quiet)

  // mount when near the viewport; play only while on screen and the tab is visible
  useEffect(() => {
    const el = box.current
    if (!el || still || active) return
    const io = new IntersectionObserver(
      ([e]) => {
        seen.current = e.isIntersecting
        if (e.isIntersecting) setNear(true)
        send(seen.current && !document.hidden ? 'playVideo' : 'pauseVideo')
      },
      { rootMargin: '200px 0px' },
    )
    io.observe(el)
    const vis = () => send(seen.current && !document.hidden ? 'playVideo' : 'pauseVideo')
    document.addEventListener('visibilitychange', vis)
    return () => {
      io.disconnect()
      document.removeEventListener('visibilitychange', vis)
    }
  }, [still, active])

  const send = (func: string, args: unknown[] = []) =>
    frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args, id, channel: 'widget' }), ORIGIN)

  // the loop: hold the clip inside [a, b); its window is known once the duration arrives
  useEffect(() => {
    if (!near || still || active) return
    let a = start ?? -1
    let b = end ?? -1
    let ready = false
    const onMsg = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || typeof e.data !== 'string') return
      let m: { event?: string; info?: { currentTime?: number; duration?: number; playerState?: number } | number }
      try {
        m = JSON.parse(e.data)
      } catch {
        return
      }
      if (m.event === 'onError') return setLive(false)
      if (m.event !== 'infoDelivery' || !m.info || typeof m.info !== 'object') return
      const { currentTime: t, duration: d, playerState: st } = m.info
      if (!ready && d && d > 0) {
        // no trim set: a stretch from a bit past a third in, clear of titles and credits
        if (a < 0) a = Math.max(0, Math.min(d - LEN, Math.round(d * 0.35)))
        if (b <= a) b = Math.min(d, a + LEN)
        b = Math.min(b, d - 0.25)
        ready = true
        send('seekTo', [a, true])
        if (seen.current && !document.hidden) send('playVideo')
      }
      if (!ready) return
      if (st === 0 || (typeof t === 'number' && t >= b)) {
        send('seekTo', [a, true])
        send('playVideo')
      }
      if (typeof t === 'number') setLive((st === undefined || st === 1) && t >= a - 0.05 && t < b + 0.2)
      else if (st !== undefined && st !== 1 && st !== 3) setLive(false)
    }
    window.addEventListener('message', onMsg)
    return () => window.removeEventListener('message', onMsg)
  }, [near, still, active, start, end])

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
      <div className="frame clean aspect-square w-full bg-black">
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
    <button ref={box} type="button" onClick={() => setActive(true)} aria-label={`play ${title} with sound`} className="loop-cover frame clean group block aspect-square w-full" data-live={live || undefined}>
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
