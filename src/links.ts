export const NAV = [
  { label: 'home', to: '/' },
  { label: 'beats', to: '/beats' },
  { label: 'sounds', to: '/sounds' },
  { label: 'music', to: '/music' },
  { label: 'about', to: '/about' },
  { label: 'contact', to: '/contact' },
] as const

// Where "enter" on the home page can take a visitor. Names only: no descriptors.
export const DESTINATIONS: readonly { label: string; to: string }[] = [
  { label: 'beats', to: '/beats' },
  { label: 'music', to: '/music' },
  { label: 'about', to: '/about' },
  { label: 'contact', to: '/contact' },
]

// Socials, BeatStars store and other editable content live in src/content/defaults.ts.
