import type { RefObject } from 'react'
import { gsap, MOTION_OK, REDUCED, ScrollTrigger, useGSAP } from './gsap.ts'

/**
 * Scroll reveals for every [data-reveal] element inside `scope` (gsap-scrolltrigger: batch).
 * Full motion: 600ms ease-out-quint rise, 60ms stagger. Reduced motion: opacity only, 300ms.
 * No crossfades between pages: each route starts from a hard cut.
 */
export function revealBatch(items: HTMLElement[], opts: { y?: number; batchMax?: () => number } = {}) {
  const mm = gsap.matchMedia()
  mm.add({ full: MOTION_OK, reduced: REDUCED }, (ctx) => {
    const reduced = !!ctx.conditions?.reduced
    gsap.set(items, { autoAlpha: 0, y: reduced ? 0 : (opts.y ?? 24) })
    ScrollTrigger.batch(items, {
      start: 'top 94%',
      once: true,
      interval: 0.08,
      batchMax: opts.batchMax,
      onEnter: (batch) =>
        gsap.to(batch, {
          autoAlpha: 1,
          y: 0,
          duration: reduced ? 0.3 : 0.6,
          ease: reduced ? 'none' : 'outQuint',
          stagger: reduced ? 0 : 0.06,
          overwrite: true,
        }),
    })
  })
  return mm
}

export function useReveal(scope: RefObject<HTMLElement | null>, key: string) {
  useGSAP(
    () => {
      const items = gsap.utils.toArray<HTMLElement>('[data-reveal]')
      if (!items.length) return
      const mm = revealBatch(items)
      return () => mm.revert()
    },
    { scope, dependencies: [key], revertOnUpdate: true },
  )
}
