import { useRef, useState, type KeyboardEvent } from 'react'
import { Link } from 'react-router-dom'
import { DESTINATIONS } from '../links.ts'
import { gsap, REDUCED, useGSAP } from '../motion/gsap.ts'

/**
 * "enter" splits into the four destinations (beats / music / about / contact). Names only.
 *
 * Motion (animate skill: choreographed tier, gsap-timeline for the sequence, gsap-react for cleanup):
 *   press  120ms  the button dips to .97 and its label fades
 *   crack  140ms  four quarter-slices of the button part by a few px and tilt
 *   split  550ms  each slice flies to its own slot and grows into a full button
 *                 (scaleX/scaleY/x/y from the slice rect, stagger 40ms, outer pieces lead)
 *   names  350ms  labels rise 8px as the white fill fades back to ink
 * All on ease-out-quint. Exit is a different, quicker motion (180ms fade + slight shrink).
 * Reduced motion: no movement, the four options cross-fade in over 200ms.
 * Only transform + opacity move. The split row sits absolutely over the button: no layout shift.
 *
 * Keyboard: WAI-ARIA menu button. Enter/Space/ArrowDown open on the first item, ArrowUp on the
 * last; arrows + Home/End move; Esc closes and returns focus; Tab closes.
 */
export default function EnterMenu({ label }: { label: string }) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const btnRef = useRef<HTMLButtonElement>(null)
  const itemRefs = useRef<(HTMLAnchorElement | null)[]>([])
  const startAt = useRef(0)
  const wasOpen = useRef(false)
  const tlRef = useRef<gsap.core.Timeline | null>(null)
  const busy = useRef(false)
  const pressedBg = useRef('')
  const refocus = useRef(false)

  const reduced = () => window.matchMedia(REDUCED).matches

  // Runs in a layout effect (useGSAP), after the row renders and before paint: measure, then split.
  const { contextSafe } = useGSAP(
    () => {
      const btn = btnRef.current
      if (!btn) return
      if (!open) {
        // coming back from the split: the button returns, slightly small, then settles
        if (wasOpen.current) {
          // opacity, not autoAlpha: visibility:hidden would make the button unable to take focus
          gsap.fromTo(btn, { opacity: 0, scale: 0.96 }, { opacity: 1, scale: 1, duration: 0.25, ease: 'outQuint', clearProps: 'transform,opacity' })
          gsap.set(btn.querySelector('.enter-label'), { clearProps: 'opacity' })
          // focus only now: while split, the button was invisible + tabIndex -1 and could not take it
          if (refocus.current) btn.focus({ preventScroll: true })
          refocus.current = false
        }
        return
      }
      wasOpen.current = true
      const items = itemRefs.current.filter(Boolean) as HTMLAnchorElement[]
      const shells = items.map((i) => i.querySelector<HTMLElement>('.split-shell')!)
      const fills = items.map((i) => i.querySelector<HTMLElement>('.split-fill')!)
      const labels = items.map((i) => i.querySelector<HTMLElement>('.split-label')!)
      items[startAt.current]?.focus({ preventScroll: true })

      if (reduced()) {
        gsap.set(fills, { opacity: 0 })
        tlRef.current = gsap.timeline().from(items, { autoAlpha: 0, duration: 0.2, ease: 'none' })
        return
      }

      const B = btn.getBoundingClientRect()
      const sliceW = B.width / items.length
      const from = items.map((item, i) => {
        const O = item.getBoundingClientRect()
        return { x: B.left + i * sliceW - O.left, y: B.top - O.top, scaleX: sliceW / O.width, scaleY: B.height / O.height }
      })
      const crack = [-5, -1.5, 1.5, 5]
      const tilt = [-2.5, -1, 1, 2.5]

      const tl = gsap.timeline({ defaults: { ease: 'outQuint' } })
      tl.set(shells, { transformOrigin: '0 0', x: (i) => from[i].x, y: (i) => from[i].y, scaleX: (i) => from[i].scaleX, scaleY: (i) => from[i].scaleY })
        .set(fills, { opacity: 1, backgroundColor: pressedBg.current || undefined })
        .set(labels, { autoAlpha: 0, y: 8 })
        .addLabel('crack')
        .to(shells, { x: (i) => from[i].x + crack[i], rotation: (i) => tilt[i], duration: 0.14 }, 'crack')
        .addLabel('split')
        .to(shells, { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, duration: 0.55, stagger: { each: 0.04, from: 'edges' } }, 'split')
        .to(fills, { opacity: 0, duration: 0.45, stagger: { each: 0.04, from: 'edges' } }, 'split+=0.12')
        .to(labels, { autoAlpha: 1, y: 0, duration: 0.35, stagger: 0.05 }, 'split+=0.25')
        .set([...shells, ...fills, ...labels], { clearProps: 'transform,opacity,visibility,backgroundColor' })
      tlRef.current = tl
    },
    { dependencies: [open], scope: wrapRef },
  )

  const openAt = contextSafe((i: number) => {
    if (open || busy.current) return
    startAt.current = i
    const btn = btnRef.current
    if (!btn || reduced()) {
      setOpen(true)
      return
    }
    busy.current = true
    // slices start in the exact colour the button had when pressed (white at rest, bone on hover)
    pressedBg.current = getComputedStyle(btn).backgroundColor
    // press: the button gives a little, the word goes, then it cracks
    gsap
      .timeline({ defaults: { ease: 'outQuint' }, onComplete: () => ((busy.current = false), setOpen(true)) })
      .to(btn, { scale: 0.97, duration: 0.12 }, 0)
      .to(btn.querySelector('.enter-label'), { opacity: 0, duration: 0.12 }, 0)
  })

  const close = contextSafe((returnFocus = true) => {
    if (!open) return
    tlRef.current?.kill()
    const items = itemRefs.current.filter(Boolean) as HTMLAnchorElement[]
    const done = () => {
      refocus.current = !!returnFocus
      setOpen(false)
    }
    if (reduced()) {
      gsap.to(items, { autoAlpha: 0, duration: 0.15, ease: 'none', onComplete: done })
      return
    }
    gsap.to(items, { autoAlpha: 0, scale: 0.96, duration: 0.18, ease: 'outQuint', stagger: { each: 0.03, from: 'edges' }, onComplete: done })
  })

  // outside tap closes (a menu, not a page)
  useGSAP(
    () => {
      if (!open) return
      const onDown = (e: PointerEvent) => {
        if (!wrapRef.current?.contains(e.target as Node)) close(false)
      }
      document.addEventListener('pointerdown', onDown)
      return () => document.removeEventListener('pointerdown', onDown)
    },
    { dependencies: [open] },
  )

  const onButtonKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      openAt(0)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      openAt(DESTINATIONS.length - 1)
    }
  }

  const onMenuKey = (e: KeyboardEvent<HTMLUListElement>) => {
    const items = itemRefs.current.filter(Boolean) as HTMLAnchorElement[]
    const i = items.indexOf(document.activeElement as HTMLAnchorElement)
    const go = (n: number) => {
      e.preventDefault()
      items[(n + items.length) % items.length]?.focus()
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') go(i + 1)
    else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') go(i - 1)
    else if (e.key === 'Home') go(0)
    else if (e.key === 'End') go(items.length - 1)
    else if (e.key === 'Escape') {
      e.preventDefault()
      close()
    } else if (e.key === 'Tab') close(false)
  }

  return (
    <div ref={wrapRef} className="relative inline-block">
      <button
        ref={btnRef}
        type="button"
        className={`btn-solid min-w-44 ${open ? 'invisible' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls="enter-split"
        aria-hidden={open || undefined}
        tabIndex={open ? -1 : 0}
        onClick={() => openAt(0)}
        onKeyDown={onButtonKey}
      >
        <span className="enter-label">{label}</span>
      </button>
      {open && (
        <ul id="enter-split" role="menu" aria-label="enter" onKeyDown={onMenuKey} className="enter-split">
          {DESTINATIONS.map((d, i) => (
            <li key={d.to} role="none" className="min-w-0">
              <Link
                ref={(el) => {
                  itemRefs.current[i] = el
                }}
                role="menuitem"
                tabIndex={-1}
                to={d.to}
                className="split-item"
              >
                <span aria-hidden="true" className="split-shell">
                  <span className="split-fill" />
                </span>
                <span className="split-label">{d.label}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
