// Built-in site content. These are the defaults the public site always falls back to.
// The /admin page can override any section; overrides live in D1 (site_content table).

export type Tier = { name: string; price: string; description: string; features: string[] }
export type Release = { title: string; artist: string; url: string; cover: string }
export type Photo = { src: string; alt: string }
export type Tile = { src: string; alt: string; wide: boolean }
export type Social = { label: string; href: string }
export type FooterSocial = Social & { show: boolean }

export type SiteContent = {
  home: { video: string; enterLabel: string; enterTo: string }
  beats: { storeId: string; tiers: Tier[] }
  music: { releases: Release[] }
  about: { bio: string[]; photo: Photo & { caption: string }; tiles: Tile[] }
  contact: { email: string; socials: Social[] }
  settings: { favicon: string; footerSocials: FooterSocial[] }
}

export type SectionKey = keyof SiteContent
export const SECTION_KEYS: SectionKey[] = ['home', 'beats', 'music', 'about', 'contact', 'settings']

export const DEFAULT_VIDEO = '/assets/koast-background.mp4'
export const DEFAULT_POSTER = '/assets/koast-poster.jpg'

// The contact form opens the visitor's mail app addressed here.
export const CONTACT_EMAIL = 'koastmgmt@gmail.com'

// Apple Music playlist for the /music band ("dive into koast: the producers").
// Paste the music.apple.com playlist URL here to turn on the embed; empty = link-out band.
export const APPLE_MUSIC_PLAYLIST_URL = 'https://music.apple.com/us/playlist/koast-the-producers/pl.04035ef73b2b4570acfdbd8afe664457'

export function appleMusicEmbed(url: string): string | null {
  try {
    const u = new URL(url)
    if (u.hostname !== 'music.apple.com') return null
    return `https://embed.music.apple.com${u.pathname}${u.search}`
  } catch {
    return null
  }
}

const SOCIALS: Social[] = [
  { label: 'instagram', href: 'https://www.instagram.com/koast' },
  { label: 'tiktok', href: 'https://www.tiktok.com/@prodbykoast' },
  { label: 'youtube', href: 'https://www.youtube.com/@prodbykoast' },
]

export const DEFAULTS: SiteContent = {
  home: { video: DEFAULT_VIDEO, enterLabel: 'enter', enterTo: '/beats' },
  beats: {
    storeId: '152669',
    tiers: [
      {
        name: 'MP3 LEASE',
        price: '',
        description:
          'Perfect for artists recording demos or independent releases. Includes a high-quality MP3 with standard commercial rights.',
        features: [
          'MP3 File',
          '1 Music Video',
          'Up to 2,500 Sales',
          'Up to 100,000 Audio Streams',
          'Radio Broadcasting Allowed',
          'Live Performances Allowed',
          'Must Credit: Produced by Koast',
        ],
      },
      {
        name: 'WAV LEASE',
        price: '',
        description:
          'Ideal for artists releasing music on Spotify, Apple Music, YouTube, and other streaming platforms. Includes uncompressed WAV audio for professional mixing and mastering.',
        features: [
          'WAV + MP3 Files',
          '1 Music Video',
          'Up to 5,000 Sales',
          'Up to 500,000 Audio Streams',
          'Radio Broadcasting Allowed',
          'Live Performances Allowed',
          'Must Credit: Produced by Koast',
        ],
      },
      {
        name: 'UNLIMITED LEASE (+ STEMS)',
        price: '',
        description:
          'The complete licensing package for serious artists. Includes WAV, MP3, and Track Stems with unlimited streaming, sales, music videos, radio broadcasting, and live performances. Koast retains ownership of the instrumental.',
        features: [
          'WAV + MP3 + STEMS',
          'Unlimited Sales',
          'Unlimited Audio Streams',
          'Unlimited Music Videos',
          'Unlimited Radio Broadcasts',
          'Live Performances Allowed',
          'Must Credit: Produced by Koast',
        ],
      },
      {
        name: 'EXCLUSIVE',
        price: '',
        description:
          'The highest level of licensing available. Includes WAV, MP3, and Track Stems with exclusive commercial rights. After purchase, the beat is removed from BeatStars and is no longer available for lease.',
        features: [
          'WAV + MP3 + STEMS',
          'Exclusive Commercial License',
          'Unlimited Commercial Use',
          'Unlimited Distribution',
          'Unlimited Audio Streams',
          'Unlimited Music Videos',
          'Unlimited Radio Broadcasting',
          'Unlimited Live Performances',
          'Beat Removed from BeatStars',
        ],
      },
    ],
  },
  music: {
    releases: [
      // IDs corrected: HiFo3DJ1cn4 is K CAMP "Life Has Changed", -vRAWtYTOhY is Shordie Shordie "Bonita".
      { artist: 'K CAMP x PnB Rock', title: 'Life Has Changed', cover: '/assets/music-kcamp-pnb.webp', url: 'https://youtu.be/HiFo3DJ1cn4' },
      { artist: 'Shordie Shordie', title: 'Bonita', cover: '/assets/music-shordie.jpg', url: 'https://youtu.be/-vRAWtYTOhY' },
      { artist: 'Yhung T.O.', title: 'Slidin', cover: '/assets/music-yhung.webp', url: 'https://youtu.be/fZ__YHzrZGk' },
    ],
  },
  about: {
    bio: [
      'Koast is a music producer, songwriter, and engineer from San Jose, California, now based in Los Angeles. Raised in a household surrounded by music, he discovered production at the age of twelve after his father, DJ Jazzy C, introduced him to FL Studio. What started as making beats in his bedroom evolved into a full-time career.',
      'Over the past decade, Koast has produced records for artists including Roddy Ricch, E-40, YG, PnB Rock, K CAMP, SOB X RBE, 03 Greedo, and more. His work has accumulated over 120 million streams, earned an RIAA Gold certification, and been featured across major releases and platforms.',
      'Beyond artist collaborations, Koast is the founder of MAKE WAVS®, an independent creative studio focused on creating timeless music, sample libraries, and tools for producers and creatives.',
    ],
    photo: { src: '/assets/koast-photo-jxgior.jpg', alt: 'Koast, music producer, portrait', caption: 'photo by @jxgior' },
    tiles: [
      { src: '/assets/about-photo-2.png', alt: 'RIAA Gold certified producer', wide: false },
      { src: '/assets/about-photo-3.png', alt: '120+ million streams, verified by muso.ai', wide: false },
      { src: '/assets/about-photo-4.png', alt: 'Work featured on Netflix, HBO Max, and NBA 2K', wide: true },
    ],
  },
  contact: { email: CONTACT_EMAIL, socials: SOCIALS },
  settings: { favicon: '/favicon.ico', footerSocials: SOCIALS.map((s) => ({ ...s, show: true })) },
}

export function beatstarsUrl(storeId: string) {
  return `https://player.beatstars.com/?storeId=${encodeURIComponent(storeId)}`
}

/** YouTube watch / short / embed URL -> video id, or null. */
export function youtubeId(url: string): string | null {
  try {
    const u = new URL(url)
    if (u.hostname === 'youtu.be') return u.pathname.slice(1).split('/')[0] || null
    if (u.hostname.endsWith('youtube.com') || u.hostname.endsWith('youtube-nocookie.com')) {
      if (u.searchParams.get('v')) return u.searchParams.get('v')
      const m = u.pathname.match(/^\/(?:embed|shorts|live)\/([^/?#]+)/)
      if (m) return m[1]
    }
  } catch {
    // not a url
  }
  return null
}

export function youtubeEmbed(url: string): string | null {
  const id = youtubeId(url)
  return id ? `https://www.youtube-nocookie.com/embed/${id}` : null
}
