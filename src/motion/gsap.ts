import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { CustomEase } from 'gsap/CustomEase'
import { useGSAP } from '@gsap/react'

gsap.registerPlugin(useGSAP, ScrollTrigger, CustomEase)

// Brand easing: ease-out-quint, cubic-bezier(0.22, 1, 0.36, 1). Same curve as --ease-out-quint in index.css.
export const OUT_QUINT = CustomEase.create('outQuint', 'M0,0 C0.22,1 0.36,1 1,1')

export const REDUCED = '(prefers-reduced-motion: reduce)'
export const MOTION_OK = '(prefers-reduced-motion: no-preference)'

export { gsap, ScrollTrigger, useGSAP }
