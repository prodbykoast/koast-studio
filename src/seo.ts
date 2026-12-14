/**
 * One source for every page's search/social metadata. Used twice:
 *  - at runtime by usePageMeta (title, description, canonical, og/twitter tags on client navigation)
 *  - at build time by the seo plugin in vite.config.ts, which writes a real HTML file per route
 *    (dist/beats.html, dist/sounds/shipwreck.html, ...) with these tags already in <head>, plus
 *    sitemap.xml and robots.txt, so crawlers and link previews never depend on running the app.
 * Keep it free of browser-only code: vite.config imports it in Node.
 */
import { DEFAULTS, type Kit, type SiteContent } from './content/defaults.ts'
import { STARTING_PRICE, type Beat } from './beats/feed.ts'
import { beatPath, typeLabel } from './beats/catalog.ts'
import { splitTitle } from './beats/format.ts'

export const SITE = 'https://koast.studio'
export const OG_IMAGE = `${SITE}/og-image.png`
/** absolute URL for a site path; an admin-set full URL stays as it is */
const abs = (u: string) => (/^https?:\/\//i.test(u) ? u : `${SITE}${u.startsWith('/') ? '' : '/'}${u}`)

export type PageMeta = {
  path: string
  title: string
  /** og:title / twitter:title when the share card should read differently from the search title */
  shareTitle?: string
  description: string
  noindex?: boolean
  /** absolute URL for og:image / twitter:image; default OG_IMAGE */
  image?: string
  imageAlt?: string
  ogType?: string
}

export const PAGES = {
  home: {
    path: '/',
    title: 'Koast | Music Producer, Songwriter & Engineer',
    shareTitle: 'koast made the wave.',
    description:
      "koast is a gold-certified music producer, songwriter and engineer. west coast born.",
  },
  beats: {
    path: '/beats',
    title: 'Buy Beats | Hip-Hop, Trap & R&B Type Beats by Koast',
    description:
      "shop hip-hop, trap, r&b and west coast beats by koast, with credits for roddy ricch, e-40 and yg. instant mp3, wav and unlimited leases.",
  },
  sounds: {
    path: '/sounds',
    title: 'Drum Kits & Sound Kits by Koast | MAKE WAVS',
    description:
      "drum kits and multi-kits by koast and make wavs®. west coast, hip-hop, trap and r&b sounds.",
  },
  music: {
    path: '/music',
    title: 'Music | Records Produced by Koast',
    description:
      "selected records produced by koast.",
  },
  about: {
    path: '/about',
    title: 'About Koast | Producer, Songwriter & Engineer',
    description:
      "koast has produced for roddy ricch, e-40, yg, pnb rock and k camp. 120m+ streams, an riaa gold record, and placements on netflix, hbo max and nba 2k.",
  },
  contact: {
    path: '/contact',
    title: 'Contact Koast | Collaborations, Custom Beats & Mixing',
    description: "contact koast's team for collaborations, custom production, mixing, licensing, placements and other inquiries.",
  },
  privacy: {
    path: '/privacy',
    title: 'Privacy | koast.studio',
    description: 'what koast.studio collects and why: analytics and ad tags, the beatstars cart, the contact form and what stays on your device.',
  },
  notFound: { path: '/404', title: 'Not Found | koast.studio', description: 'This page does not exist on koast.studio.', noindex: true },
} satisfies Record<string, PageMeta>

export type PageKey = keyof typeof PAGES

/* ---- kits (same naming as src/pages/Sounds.tsx) ---- */
export const kitName = (k: Kit) => k.name.trim().toLowerCase()
export const kitSlug = (k: Kit) => kitName(k).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
export const kitPath = (k: Kit) => `/sounds/${kitSlug(k)}`
const isFree = (k: Kit) => /^\s*(free|\$?0(\.0+)?)\s*$/i.test(k.price)
const priceNumber = (k: Kit) => (isFree(k) ? 0 : Number.parseFloat(k.price.replace(/[^0-9.]/g, '')))

const clip = (s: string, n = 158) => {
  const t = s.replace(/\s+/g, ' ').trim()
  if (t.length <= n) return t
  const cut = t.slice(0, n - 1)
  return `${cut.slice(0, cut.lastIndexOf(' ')).replace(/[\s,.;:-]+$/, '')}…`
}

export function kitMeta(k: Kit): PageMeta {
  const name = k.name.trim().toUpperCase()
  const type = k.type.trim().toLowerCase() || 'sound kit'
  const free = isFree(k)
  return {
    path: kitPath(k),
    title: `${name} ${free ? `Free ${titleCase(type)}` : titleCase(type)} by Koast | MAKE WAVS`,
    description: clip(k.description[0] ?? `${name}, a ${type} by Koast.`),
  }
}
const titleCase = (s: string) => s.replace(/\b[a-z]/g, (c) => c.toUpperCase())

/* ---- structured data (schema.org JSON-LD) ---- */
const PERSON_ID = `${SITE}/#koast`

export function siteGraph(content: SiteContent = DEFAULTS) {
  const sameAs = [
    ...content.contact.socials.map((s) => s.href),
    'https://www.beatstars.com/koast',
    content.about.geniusUrl.replace(/\/songs\/?$/, ''), // the artist page, not its song list
  ].filter((u, i, a) => u && a.indexOf(u) === i)
  return {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebSite', '@id': `${SITE}/#website`, url: `${SITE}/`, name: 'koast.studio', publisher: { '@id': PERSON_ID } },
      {
        '@type': 'Person',
        '@id': PERSON_ID,
        name: 'Koast',
        url: `${SITE}/`,
        image: abs(content.about.photo.src),
        jobTitle: 'Music Producer',
        description: 'Music producer, songwriter, and engineer from San Jose, California, based in Los Angeles.',
        homeLocation: { '@type': 'Place', name: 'Los Angeles, California' },
        knowsAbout: ['Music production', 'Hip-hop', 'Trap', 'R&B', 'West Coast hip-hop', 'Songwriting', 'Audio engineering'],
        award: 'RIAA Gold certification',
        sameAs,
      },
      { '@type': 'Organization', '@id': `${SITE}/#makewavs`, name: 'MAKE WAVS', founder: { '@id': PERSON_ID } },
    ],
  }
}

export function kitGraph(k: Kit) {
  const m = kitMeta(k)
  const price = priceNumber(k)
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Product',
        name: k.name.trim().toUpperCase(),
        category: k.type.trim(),
        description: k.description.join(' '),
        ...(k.cover ? { image: abs(k.cover) } : {}),
        url: `${SITE}${m.path}`,
        brand: { '@id': `${SITE}/#makewavs` },
        ...(Number.isFinite(price) && k.href
          ? { offers: { '@type': 'Offer', price: price.toFixed(2), priceCurrency: 'USD', availability: 'https://schema.org/InStock', url: k.href } }
          : {}),
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'sounds', item: `${SITE}/sounds` },
          { '@type': 'ListItem', position: 2, name: kitName(k), item: `${SITE}${m.path}` },
        ],
      },
    ],
  }
}

export function musicGraph(content: SiteContent = DEFAULTS) {
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: 'Records produced by Koast',
    itemListElement: content.music.releases.map((r, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      item: { '@type': 'MusicRecording', name: r.title, byArtist: { '@type': 'MusicGroup', name: r.artist }, url: r.url, producer: { '@id': PERSON_ID } },
    })),
  }
}

/* ---- one page per beat (/beats/<slug>), all from the BeatStars feed ---- */
const usd = (n: number) => `$${n.toFixed(2)}`

export function beatMeta(b: Beat, slug: string): PageMeta {
  const name = splitTitle(b.title).name.trim()
  const type = typeLabel(b)
  const facts = [b.bpm ? `${Math.round(b.bpm)} bpm` : null, b.key].filter(Boolean).join(', ')
  return {
    path: beatPath(slug),
    // "ALL FOR ME | Drake x Bryson Tiller Type Beat by Koast"
    title: `${name.toUpperCase()} | ${type ?? 'Beat'} by Koast`,
    // site voice: lowercase, plain
    description: [
      `${name.toLowerCase()} is a ${(type ?? 'beat').toLowerCase()} by koast.`,
      facts ? `${facts}.` : null,
      `instant mp3, wav and unlimited leases from ${usd(b.price ?? STARTING_PRICE)}.`,
    ]
      .filter(Boolean)
      .join(' '),
    image: b.artwork || undefined,
    imageAlt: b.artwork ? `${name} cover art` : undefined,
    ogType: 'music.song',
  }
}

export function beatGraph(b: Beat, slug: string) {
  const m = beatMeta(b, slug)
  const name = splitTitle(b.title).name.trim().toUpperCase()
  const url = `${SITE}${m.path}`
  const offer = {
    '@type': 'Offer',
    price: (b.price ?? STARTING_PRICE).toFixed(2),
    priceCurrency: 'USD',
    availability: 'https://schema.org/InStock',
    url: b.url ?? url,
    description: 'MP3 lease, the starting license',
  }
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': ['MusicRecording', 'Product'],
        '@id': `${url}#beat`,
        name,
        url,
        description: m.description,
        ...(b.artwork ? { image: b.artwork } : {}),
        byArtist: { '@id': `${SITE}/#koast` },
        producer: { '@id': `${SITE}/#koast` },
        brand: { '@type': 'Brand', name: 'Koast' },
        ...(b.released ? { datePublished: new Date(b.released > 1e12 ? b.released : b.released * 1000).toISOString().slice(0, 10) } : {}),
        ...(b.tags.length ? { genre: b.tags.slice(0, 6), keywords: b.tags.join(', ') } : {}),
        ...(b.bpm || b.key
          ? {
              additionalProperty: [
                ...(b.bpm ? [{ '@type': 'PropertyValue', name: 'BPM', value: Math.round(b.bpm) }] : []),
                ...(b.key ? [{ '@type': 'PropertyValue', name: 'Key', value: b.key }] : []),
              ],
            }
          : {}),
        offers: offer,
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'beats', item: `${SITE}/beats` },
          { '@type': 'ListItem', position: 2, name: name.toLowerCase(), item: url },
        ],
      },
    ],
  }
}
