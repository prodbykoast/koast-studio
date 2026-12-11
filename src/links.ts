export const NAV = [
  { label: 'home', to: '/' },
  { label: 'beats', to: '/beats' },
  { label: 'sounds', to: '/sounds' },
  { label: 'music', to: '/music' },
  { label: 'about', to: '/about' },
  { label: 'contact', to: '/contact' },
] as const

// Where "enter" on the home page can take a visitor. A note only where it earns its place.
export const DESTINATIONS: readonly { label: string; to: string; note?: string }[] = [
  { label: 'beats', to: '/beats' },
  { label: 'music', to: '/music', note: 'releases + playlists' },
  { label: 'about', to: '/about' },
  { label: 'contact', to: '/contact', note: "let's work" },
]

// Socials, BeatStars store and other editable content live in src/content/defaults.ts.
