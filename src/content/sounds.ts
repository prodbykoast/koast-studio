// Drum kits on /sounds. Copy is verbatim from the original koast.studio sounds page.
// Covers are the original Squarespace artwork, bundled in /public/assets/kits/: re-encoded as plain
// sRGB baseline JPEGs with no EXIF / ICC / XMP, under new names so no phone reuses a stale cached copy.
export type Kit = {
  title: string
  tag: string
  cover: string
  coverPx: number // the cover file's real pixel size (square)
  href: string
  cta: string
  description: string[]
  contents: string[]
  total: string
  placements: string[]
}

export const KITS: Kit[] = [
  {
    title: 'SHIPWRECK (Drum Kit)',
    tag: 'FREE',
    cover: '/assets/kits/shipwreck-cover.jpg',
    coverPx: 1200,
    href: 'https://www.beatstars.com/koast/sound-kits/275671',
    cta: 'download SHIPWRECK (Drum Kit) - FREE',
    description: [
      "SHIPWRECK is one of the first releases from MAKE WAVS® - a drum kit built around the sounds we've kept closest over the years. Every one-shot has been carefully shaped by hand, reflecting our West Coast roots and the modern sounds of hip-hop, trap, and R&B. Inside you'll find clean, hard-hitting drums designed to become part of your everyday workflow.",
      'Our first release, free for the producer community.',
    ],
    contents: ['• 12 Kicks • 8 808s • 8 Claps', '• 8 Snares/Rims • 11 Hi-Hats • 5 Open Hats', '• 12 Percussion • 6 Drum Loops • 2 Percussion Loops'],
    total: '70+ Total Sounds - Compatible with any DAW.',
    placements: ['Lil Pump x Smokepurpp - All Figured Out', 'Drelue - Roulette'],
  },
  {
    title: 'WAVEWORLD [Multi-kit]',
    tag: '',
    cover: '/assets/kits/waveworld-cover.jpg',
    coverPx: 1080,
    href: 'https://www.beatstars.com/koast/sound-kits/275485',
    cta: 'buy waveworld [multi-kit] - $49.99',
    description: [
      'WAVEWORLD is a collection of sounds built from real sessions, placements, and collaborations. This multi-kit captures the drums, one-shots, loops, and textures that have shaped my production over the years. Inspired by artists like Drake, Don Toliver, YG, BLXST, and Kanye West, along with producers such as Metro Boomin, Boi-1da, Mustard, Tay Keith, Cardo, and BNYX®, this multi-kit is my own interpretation of the influences that have shaped my sound.',
      "Inside you'll find 170+ royalty-free sounds, including original drums, melody loops, percussion loops, FX, and instrument one-shots.",
    ],
    contents: [
      '• 17 Kicks • 19 808s • 12 Claps • 22 Snares',
      '• 10 Rims • 9 Percussion • 14 FX • 8 Drum Loops',
      '• 14 Melody Loops • 8 Percussion Loops • 40 One-Shots',
    ],
    total: '170+ Total Sounds - Compatible with any DAW.',
    placements: ['Drelue - Risky', 'E-40 - Conmackulations (Remix)'],
  },
]

// YouTube videos for the "sounds heard on" rows, keyed by the placement string above.
// Only IDs whose public listing shows the matching title + artist are here:
//   iThALvplXLU  "Smokepurpp - All Figured Out Ft. Lil Pump"
//   4jrJ-ry1-uE  "E-40 x Koast - CONMACKULATIONS (NBA 2K25 Winning ...)"
// Drelue's Risky and Roulette (City of Angels, 2026) are verified on Spotify (see PLACEMENT_COVERS)
// but have no verified YouTube video, so those rows get no player rather than a guessed one.
export const PLACEMENT_VIDEOS: Record<string, string> = {
  'Lil Pump x Smokepurpp - All Figured Out': 'iThALvplXLU',
  'E-40 - Conmackulations (Remix)': '4jrJ-ry1-uE',
}

// Artwork for the "sounds heard on" rows, keyed like PLACEMENT_VIDEOS, as files in /public/assets/credits/.
// If a file is missing or fails to load, the row falls back to its kit cover (never a broken image).
//   Roulette, Risky: Drelue's City of Angels release art, verified on Spotify
//     (Roulette track 2UzZWRhS5IWMnNTzWS5oDA; Risky 2aYVBce6YiUgoEHkFWJCYm, also 11EsLkWGapl3oZNPB65nNp).
//   Conmackulations (Remix): the NBA 2K25 cover art, where the sync placement was (confirmed by Cory).
//   All Figured Out: unreleased/leaked; the image Cory supplied, the one most pages use.
export const PLACEMENT_COVERS: Record<string, string> = {
  'Lil Pump x Smokepurpp - All Figured Out': '/assets/credits/all-figured-out.jpg',
  'Drelue - Roulette': '/assets/credits/roulette.jpg',
  'Drelue - Risky': '/assets/credits/risky.jpg',
  'E-40 - Conmackulations (Remix)': '/assets/credits/conmackulations.jpg',
}
