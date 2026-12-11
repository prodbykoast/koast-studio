export const NAV = [
  { label: 'home', to: '/' },
  { label: 'beats', to: '/beats' },
  { label: 'sounds', to: '/sounds' },
  { label: 'music', to: '/music' },
  { label: 'about', to: '/about' },
  { label: 'contact', to: '/contact' },
] as const

// Where "enter" on the home page can take a visitor.
export const DESTINATIONS = [
  { label: 'beats', to: '/beats', note: 'licenses + store' },
  { label: 'music', to: '/music', note: 'releases + playlists' },
  { label: 'about', to: '/about', note: 'from coast to koast' },
  { label: 'contact', to: '/contact', note: "let's work" },
] as const

// Socials, BeatStars store and other editable content live in src/content/defaults.ts.
