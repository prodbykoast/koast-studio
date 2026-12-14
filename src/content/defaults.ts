// Built-in site content. These are the defaults the public site always falls back to.
// The /admin page can override any section; overrides live in D1 (site_content table).

export type Tier = { name: string; description: string; features: string[] }
// loopStart/loopEnd: the muted clip on the music page, in seconds or m:ss. empty = automatic (mid-video).
// loopVideo: optional uploaded mp4 played muted on the square instead of the youtube clip (no youtube
// player, so none of its icons). loopStart/loopEnd then trim that file; empty = the whole file.
export type Release = { title: string; artist: string; url: string; cover: string; loopStart: string; loopEnd: string; loopVideo: string }
export type Photo = { src: string; alt: string }
export type Stat = { big: string; label: string }
export type Social = { label: string; href: string }
export type FooterSocial = Social & { show: boolean }
// A sound kit on /sounds and its own page /sounds/<name>. price: "free" or e.g. "$49.99".
export type Kit = { name: string; type: string; price: string; cover: string; href: string; description: string[]; contents: string[]; total: string }
// A "sounds heard on" credit. kit = the kit's name; video = a YouTube link (empty = no player).
export type Credit = { track: string; artist: string; kit: string; video: string; cover: string }
// A beat whose loop analysis lands bar 1 off the one: move it by `shift` half beats (-8..8).
export type LoopFix = { id: string; shift: number }
export type SyncLogos = { netflix: boolean; hbomax: boolean; nba2k: boolean }

export type SiteContent = {
  // poster: still shown until the video plays (and when autoplay is blocked). empty = automatic.
  home: { video: string; poster: string; enterLabel: string }
  beats: { storeId: string; bulkDeals: string; tiers: Tier[]; loopFixes: LoopFix[] }
  music: { subtitle: string; releases: Release[]; playlistName: string; playlistUrl: string }
  sounds: { kits: Kit[]; credits: Credit[] }
  about: { bio: string[]; photo: Photo & { caption: string }; stats: Stat[]; sync: SyncLogos; workedWith: string[]; geniusUrl: string }
  contact: { email: string; socials: Social[] }
  settings: {
    favicon: string
    footerSocials: FooterSocial[]
    /** tracking IDs, all empty = no tags load (src/analytics.ts) */
    ga4Id: string
    metaPixelId: string
    googleAdsId: string
    googleAdsCheckoutLabel: string
  }
}

export type SectionKey = keyof SiteContent
export const SECTION_KEYS: SectionKey[] = ['home', 'beats', 'music', 'sounds', 'about', 'contact', 'settings']

export const DEFAULT_VIDEO = '/assets/koast-background.mp4'
export const DEFAULT_POSTER = '/assets/koast-poster.jpg'

// The contact form posts to /api/contact (Pages Function). The destination is server-only:
// contact.email is filled in from admin and never sent to the public site; empty = the built-in
// management address kept in functions/_lib/contact.ts.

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
  home: { video: DEFAULT_VIDEO, poster: '', enterLabel: 'enter' },
  beats: {
    storeId: '152669',
    bulkDeals: 'bulk deals on leases: buy 2 get 1 free, buy 4 get 2 free.',
    tiers: [
      {
        name: 'MP3 LEASE',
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
    loopFixes: [],
  },
  music: {
    subtitle: "koast's selected",
    playlistName: 'dive into koast: the producers',
    playlistUrl: APPLE_MUSIC_PLAYLIST_URL,
    releases: [
      // IDs corrected: HiFo3DJ1cn4 is K CAMP "Life Has Changed", -vRAWtYTOhY is Shordie Shordie "Bonita".
      { artist: 'K CAMP x PnB Rock', title: 'Life Has Changed', cover: '/assets/music-kcamp-pnb.webp', url: 'https://youtu.be/HiFo3DJ1cn4', loopStart: '', loopEnd: '', loopVideo: '' },
      { artist: 'Shordie Shordie', title: 'Bonita', cover: '/assets/music-shordie.jpg', url: 'https://youtu.be/-vRAWtYTOhY', loopStart: '', loopEnd: '', loopVideo: '' },
      { artist: 'Yhung T.O.', title: 'Slidin', cover: '/assets/music-yhung.webp', url: 'https://youtu.be/fZ__YHzrZGk', loopStart: '', loopEnd: '', loopVideo: '' },
    ],
  },
  about: {
    bio: [
      'Koast is a music producer, songwriter, and engineer from San Jose, California, now based in Los Angeles. Raised in a household surrounded by music, he discovered production at the age of twelve after his father, DJ Jazzy C, introduced him to FL Studio. What started as making beats in his bedroom evolved into a full-time career.',
      'Over the past decade, Koast has produced records for artists including Roddy Ricch, E-40, YG, PnB Rock, K CAMP, SOB X RBE, 03 Greedo, and more. His work has accumulated over 120 million streams, earned an RIAA Gold certification, and been featured across major releases and platforms.',
      'Beyond artist collaborations, Koast is the founder of MAKE WAVS®, an independent creative studio focused on creating timeless music, sample libraries, and tools for producers and creatives.',
    ],
    photo: { src: '/assets/koast-photo-jxgior.jpg', alt: 'Koast, music producer, portrait', caption: 'photo by @jxgior' },
    // proof, biggest number first; each label reads on its own
    stats: [
      { big: '120M+', label: 'streams across all platforms' },
      { big: 'Gold', label: 'RIAA certified' },
    ],
    sync: { netflix: true, hbomax: true, nba2k: true },
    // "worked with" on /about: the names the bio lists, plus Shordie Shordie from the music page.
    // Yhung T.O. left out on purpose (he's in SOB x RBE). Editable in /admin; an empty list falls back to this.
    workedWith: ['Roddy Ricch', 'E-40', 'YG', 'PnB Rock', 'K CAMP', 'SOB X RBE', '03 Greedo', 'Shordie Shordie'],
    geniusUrl: 'https://genius.com/artists/Koast/songs',
  },
  sounds: {
    kits: [
      {
        name: 'SHIPWRECK',
        type: 'drum kit',
        price: 'free',
        cover: '/assets/kits/shipwreck-cover.jpg',
        href: 'https://www.beatstars.com/koast/sound-kits/275671',
        description: [
          "SHIPWRECK is one of the first releases from MAKE WAVS® - a drum kit built around the sounds we've kept closest over the years. Every one-shot has been carefully shaped by hand, reflecting our West Coast roots and the modern sounds of hip-hop, trap, and R&B. Inside you'll find clean, hard-hitting drums designed to become part of your everyday workflow.",
          'Our first release, free for the producer community.',
        ],
        contents: ['• 12 Kicks • 8 808s • 8 Claps', '• 8 Snares/Rims • 11 Hi-Hats • 5 Open Hats', '• 12 Percussion • 6 Drum Loops • 2 Percussion Loops'],
        total: '70+ Total Sounds - Compatible with any DAW.',
      },
      {
        name: 'WAVEWORLD',
        type: 'multi-kit',
        price: '$49.99',
        cover: '/assets/kits/waveworld-cover.jpg',
        href: 'https://www.beatstars.com/koast/sound-kits/275485',
        description: [
          'WAVEWORLD is a collection of sounds built from real sessions, placements, and collaborations. This multi-kit captures the drums, one-shots, loops, and textures that have shaped my production over the years. Inspired by artists like Drake, Don Toliver, YG, BLXST, and Kanye West, along with producers such as Metro Boomin, Boi-1da, Mustard, Tay Keith, Cardo, and BNYX®, this multi-kit is my own interpretation of the influences that have shaped my sound.',
          "Inside you'll find 170+ royalty-free sounds, including original drums, melody loops, percussion loops, FX, and instrument one-shots.",
        ],
        contents: ['• 17 Kicks • 19 808s • 12 Claps • 22 Snares', '• 10 Rims • 9 Percussion • 14 FX • 8 Drum Loops', '• 14 Melody Loops • 8 Percussion Loops • 40 One-Shots'],
        total: '170+ Total Sounds - Compatible with any DAW.',
      },
    ],
    // Videos: DgmyrqMb34U (All Figured Out) and k1Czdh_sm8Q (Risky) supplied by Cory, Dec 11;
    //   4jrJ-ry1-uE "E-40 x Koast - CONMACKULATIONS (NBA 2K25 ...)". Roulette removed at Cory's request.
    // Covers (files in /public/assets/credits/; a missing file falls back to the kit cover):
    //   Risky: Drelue City of Angels art (Spotify 2aYVBce6YiUgoEHkFWJCYm / 11EsLkWGapl3oZNPB65nNp).
    //   Conmackulations (Remix): the NBA 2K25 cover (the sync placement). All Figured Out: image supplied by Cory (leaked song).
    credits: [
      { track: 'All Figured Out', artist: 'Lil Pump x Smokepurpp', kit: 'SHIPWRECK', video: 'https://youtu.be/DgmyrqMb34U', cover: '/assets/credits/all-figured-out.jpg' },
      { track: 'Risky', artist: 'Drelue', kit: 'WAVEWORLD', video: 'https://youtu.be/k1Czdh_sm8Q', cover: '/assets/credits/risky.jpg' },
      { track: 'Conmackulations (Remix)', artist: 'E-40', kit: 'WAVEWORLD', video: 'https://youtu.be/4jrJ-ry1-uE', cover: '/assets/credits/conmackulations.jpg' },
    ],
  },
  contact: { email: '', socials: SOCIALS },
  settings: { favicon: '/favicon.ico', footerSocials: SOCIALS.map((s) => ({ ...s, show: true })), ga4Id: 'G-T57QLLDR7R', metaPixelId: '1864951778263817', googleAdsId: '', googleAdsCheckoutLabel: '' },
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
