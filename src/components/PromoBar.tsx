import { useLayoutEffect, useRef, useState } from 'react'

const SPEED = 40 // px per second: calm and constant at every width

/* A cream announcement strip that scrolls `text` left forever. The track holds two identical
   halves, each wide enough to cover the bar, and the keyframes move it exactly one half, so the
   wrap is seamless. Reduced motion: one static, centred copy. */
export default function PromoBar({ text }: { text: string }) {
  const barRef = useRef<HTMLDivElement>(null)
  const itemRef = useRef<HTMLSpanElement>(null)
  const [copies, setCopies] = useState(2)
  const [dur, setDur] = useState(30)
  const [still, setStill] = useState(false)

  useLayoutEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const measure = () => {
      setStill(mq.matches)
      const bar = barRef.current?.offsetWidth ?? 0
      const item = itemRef.current?.offsetWidth ?? 0
      if (!bar || !item) return
      const n = Math.max(1, Math.ceil(bar / item))
      setCopies(n)
      setDur((n * item) / SPEED)
    }
    measure()
    const ro = new ResizeObserver(measure)
    if (barRef.current) ro.observe(barRef.current)
    mq.addEventListener('change', measure)
    document.fonts?.ready.then(measure).catch(() => {})
    return () => {
      ro.disconnect()
      mq.removeEventListener('change', measure)
    }
  }, [text])

  const item = (key: string, ref?: React.Ref<HTMLSpanElement>) => (
    <span key={key} ref={ref} className="flex shrink-0 items-center">
      <span className="whitespace-nowrap px-5">{text}</span>
      <span aria-hidden="true">•</span>
    </span>
  )
  const half = (h: number) => Array.from({ length: copies }, (_, i) => item(`${h}-${i}`, h === 0 && i === 0 ? itemRef : undefined))

  return (
    <div ref={barRef} className="promo-bar" role="note" aria-label={text}>
      <div aria-hidden="true" className="promo-track py-2 text-xs font-bold lowercase" style={{ ['--promo-dur' as string]: `${dur}s` }}>
        {still ? <span className="whitespace-nowrap px-5">{text}</span> : [...half(0), ...half(1)]}
      </div>
    </div>
  )
}
