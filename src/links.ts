export const SOUNDS_URL = 'https://makewavs.studio'
export const BEATSTARS_URL = 'https://player.beatstars.com/?storeId=152669'
export const YOUTUBE_URL = 'https://www.youtube.com/@prodbykoast'

export const NAV = [
  { label: 'home', to: '/' },
  { label: 'beats', to: '/beats' },
  { label: 'sounds', href: SOUNDS_URL },
  { label: 'about', to: '/about' },
  { label: 'music', to: '/music' },
  { label: 'contact', to: '/contact' },
] as const

export const SOCIALS = [
  { label: 'instagram', href: 'https://www.instagram.com/koast' },
  { label: 'tiktok', href: 'https://www.tiktok.com/@prodbykoast' },
  { label: 'youtube', href: YOUTUBE_URL },
] as const
