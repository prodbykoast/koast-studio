/**
 * One source for every page's search/social metadata. Used twice:
 *  - at runtime by usePageMeta (title, description, canonical, og/twitter tags on client navigation)
 *  - at build time by the seo plugin in vite.config.ts, which writes a real HTML file per route
 *    (dist/beats.html, dist/sounds/shipwreck.html, ...) with these tags already in <head>, plus
 *    sitemap.xml and robots.txt, so crawlers and link previews never depend on running the app.
 * Keep it free of browser-only code: vite.config imports it in Node.
 */
import { DEFAULTS, type Kit, type SiteContent } from './content/defaults.ts'

export const SITE = 'https://koast.studio'
export const OG_IMAGE = `${SITE}/og-image.png`

export type PageMeta = { path: string; title: string; description: string; noindex?: boolean }

export const PAGES = {
  home: {
    path: '/',
    title: 'Koast | Music Producer, Songwriter & Engineer',
    description:
      'Koast is a Gold-certified music producer, songwriter and engineer from San Jose, now in LA. Records with Roddy Ricch, E-40, YG and more. Beats and sound kits.',
  },
  beats: {
    path: '/beats',
    title: 'Buy Beats | Hip-Hop, Trap & R&B Type Beats by Koast',
    description:
      'Buy beats from Koast, producer for Roddy Ricch, E-40 and YG. Hip-hop, trap, R&B and West Coast type beats with instant MP3, WAV and unlimited leases.',
  },
  sounds: {
    path: '/sounds',
    title: 'Drum Kits & Sound Kits by Koast | MAKE WAVS',
    description:
      'Drum kits and multi-kits from Koast and MAKE WAVS: West Coast, hip-hop, trap and R&B sounds, royalty-free and ready for any DAW. SHIPWRECK is free.',
  },
  music: {
    path: '/music',
    title: 'Music | Records Produced by Koast',
    description:
      'Selected records produced by Koast, from K CAMP x PnB Rock to Shordie Shordie and Yhung T.O., plus the playlist dive into koast: the producers.',
  },
  about: {
    path: '/about',
    title: 'About Koast | Producer, Songwriter & Engineer',
    description:
      'Koast has produced for Roddy Ricch, E-40, YG, PnB Rock and K CAMP: 120M+ streams, RIAA Gold, and placements on Netflix, HBO Max and NBA 2K.',
  },
  contact: {
    path: '/contact',
    title: 'Contact Koast | Collaborations, Custom Beats & Mixing',
    description: "Reach Koast's team for collaborations, custom production, mixing, licensing, placements and other inquiries.",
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
        image: `${SITE}${content.about.photo.src}`,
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
        image: `${SITE}${k.cover}`,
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
