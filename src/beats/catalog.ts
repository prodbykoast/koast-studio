/**
 * Beat catalog helpers shared by the app, the build (vite.config.ts) and Pages Functions.
 * Pure: no DOM, no storage. Slugs, type labels and related-beat ranking all derive from the
 * BeatStars feed itself, so a new upload gets its page, title and sitemap entry with no edits.
 */
import type { Beat } from './feed.ts'
import { splitTitle } from './format.ts'

export const slugify = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

/**
 * id -> slug for a whole catalog. Slug = the beat's name ("ALL FOR ME" -> all-for-me). If two
 * beats share a name, the older upload keeps the plain slug and the newer gets "-<BeatStars id>",
 * so existing URLs never change when a duplicate name is uploaded later.
 */
export function slugMap(beats: Beat[]): Map<string, string> {
  const byAge = [...beats].sort((a, b) => a.released - b.released || a.id.localeCompare(b.id))
  const taken = new Set<string>()
  const out = new Map<string, string>()
  for (const b of byAge) {
    const base = slugify(splitTitle(b.title).name) || b.id.toLowerCase()
    const slug = taken.has(base) ? `${base}-${b.id.replace(/^TK/i, '')}` : base
    taken.add(slug)
    out.set(b.id, slug)
  }
  return out
}

export const beatPath = (slug: string) => `/beats/${slug}`

export function findBySlug(beats: Beat[], slug: string): Beat | null {
  const map = slugMap(beats)
  return beats.find((b) => map.get(b.id) === slug) ?? null
}

/**
 * The type line as a clean label: "Drake x 21 Savage Type" -> "Drake x 21 Savage Type Beat",
 * "Shordie Shordie x Kalan.FrFr" -> "Shordie Shordie x Kalan.FrFr Type Beat". No type -> null.
 */
export function typeLabel(b: Beat): string | null {
  const { sub } = splitTitle(b.title)
  const who = sub?.replace(/\s*\btype(\s+beats?)?\s*$/i, '').trim()
  return who ? `${who} Type Beat` : null
}

/** Beats most like this one: shared tags, then shared artists in the type line, then newest. */
export function related(beat: Beat, beats: Beat[], n = 5): Beat[] {
  const artists = (b: Beat) =>
    new Set(
      (splitTitle(b.title).sub ?? '')
        .replace(/\s*\btype(\s+beats?)?\s*$/i, '')
        .toLowerCase()
        .split(/\s+x\s+/)
        .map((s) => s.trim())
        .filter(Boolean),
    )
  const mine = new Set(beat.tags)
  const myArtists = artists(beat)
  return beats
    .filter((b) => b.id !== beat.id)
    .map((b) => {
      const tags = b.tags.filter((t) => mine.has(t)).length
      const art = [...artists(b)].filter((a) => myArtists.has(a)).length
      return { b, score: art * 3 + tags }
    })
    .sort((x, y) => y.score - x.score || y.b.released - x.b.released)
    .slice(0, n)
    .map((x) => x.b)
}
