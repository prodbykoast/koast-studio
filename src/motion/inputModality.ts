/**
 * Keyboard vs pointer, site-wide. Focus rings are for keyboard users only: iOS Safari treats any
 * programmatic focus after a tap as :focus-visible (a tap never focuses the button first), which
 * drew rings around the menu's first link and the hamburger. <html data-input="keyboard|pointer">
 * drives the CSS; components ask usingKeyboard() before moving focus into something they opened.
 * Starts as "pointer": nothing is ringed on first launch until a key is pressed.
 */
let mode: 'keyboard' | 'pointer' = 'pointer'

const set = (m: typeof mode) => {
  if (mode === m && document.documentElement.dataset.input === m) return
  mode = m
  document.documentElement.dataset.input = m
}

export const usingKeyboard = () => mode === 'keyboard'

export function trackInputModality() {
  if (typeof window === 'undefined') return
  document.documentElement.dataset.input = mode
  window.addEventListener(
    'keydown',
    (e) => {
      // typing in a field isn't navigation; modifier-only presses aren't either
      if (e.metaKey || e.ctrlKey || e.altKey || ['Shift', 'Meta', 'Control', 'Alt'].includes(e.key)) return
      const t = e.target as HTMLElement | null
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && e.key !== 'Tab') return
      set('keyboard')
    },
    true,
  )
  for (const ev of ['pointerdown', 'mousedown', 'touchstart'] as const) window.addEventListener(ev, () => set('pointer'), { capture: true, passive: true })
}
