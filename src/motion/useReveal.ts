import type { RefObject } from 'react'
import { gsap, MOTION_OK, ScrollTrigger, useGSAP } from './gsap.ts'

/**
 * Scroll reveals for every [data-reveal] element inside `scope`.
 * 600ms ease-out-quint, a short rise, no crossfades between pages. Skipped entirely
 * when the visitor prefers reduced motion (content is simply visible).
 */
export function useReveal(scope: RefObject<HTMLElement | null>, key: string) {
  useGSAP(
    () => {
      const mm = gsap.matchMedia()
      mm.add(MOTION_OK, () => {
        const items = gsap.utils.toArray<HTMLElement>('[data-reveal]')
        if (!items.length) return
        gsap.set(items, { autoAlpha: 0, y: 24 })
        ScrollTrigger.batch(items, {
          start: 'top 94%',
          once: true,
          onEnter: (batch) =>
            gsap.to(batch, { autoAlpha: 1, y: 0, duration: 0.6, ease: 'outQuint', stagger: 0.07, overwrite: true }),
        })
      })
      return () => mm.revert()
    },
    { scope, dependencies: [key], revertOnUpdate: true },
  )
}
