export const SOUNDS_URL = 'https://makewavs.studio'

export const NAV = [
  { label: 'home', to: '/' },
  { label: 'beats', to: '/beats' },
  { label: 'sounds', href: SOUNDS_URL },
  { label: 'about', to: '/about' },
  { label: 'music', to: '/music' },
  { label: 'contact', to: '/contact' },
] as const

// Socials, BeatStars store and other editable content live in src/content/defaults.ts.
