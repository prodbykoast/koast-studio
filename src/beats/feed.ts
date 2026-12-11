// Live BeatStars catalog for /beats, read client-side from the Algolia index that powers the
// BeatStars player. Public, search-only credentials (the same ones the BeatStars player ships).
// Queried at runtime on every visit, so new uploads show up without a redeploy.

export const ALGOLIA_APP_ID = 'NMMGZJQ6QI'
export const ALGOLIA_SEARCH_KEY = 'b3513eb709fe8f44b4d5c191b63ea47'
export const ALGOLIA_INDEX = 'public_prod_inventory_track_index_bycustom'
export const BEATSTARS_MEMBER_ID = 'MR161272' // "MR" + BeatStars user id 161272

export const PREVIEW_URL = (v2id: string) => `https://main.v2.beatstars.com/stream?id=${encodeURIComponent(v2id)}&return=audio`

// Verified against main.v2.beatstars.com/blaze?id=152669: MP3 LEASE $19.99 is the cheapest license.
export const STARTING_PRICE = 19.99

export type Beat = {
  id: string
  title: string
  artwork: string
  bpm: number | null
  key: string | null
  tags: string[]
  released: number
  url: string | null
  price: number | null
  peaks: number[] | null
  preview: string
}

type Hit = Record<string, unknown>
const obj = (v: unknown): Hit => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Hit) : {})
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
const num = (v: unknown) => {
  const n = typeof v === 'string' ? parseFloat(v) : typeof v === 'number' ? v : NaN
  return Number.isFinite(n) && n > 0 ? n : null
}
const list = (v: unknown) =>
  Array.isArray(v)
    ? v.map((x) => (typeof x === 'string' ? x : str(obj(x).name) ?? str(obj(x).title) ?? str(obj(x).value))).filter((x): x is string => !!x)
    : []

/** The beat's own page on BeatStars, taken from the feed: a URL field if the hit carries one. */
function trackUrl(hit: Hit): string | null {
  const isBeatUrl = (s: string) => /^https:\/\/(www\.)?beatstars\.com\/(beat|tracks?|[^/]+\/tracks?)\//.test(s)
  for (const k of ['permalink', 'shareUrl', 'share_url', 'url', 'link', 'seoUrl', 'trackUrl']) {
    const v = str(hit[k]) ?? str(obj(hit.metadata)[k]) ?? str(obj(hit.seo)[k])
    if (v && isBeatUrl(v)) return v
  }
  // any other string field that is a beatstars.com beat URL
  const stack: unknown[] = [hit]
  while (stack.length) {
    const v = stack.pop()
    if (typeof v === 'string' && isBeatUrl(v)) return v
    if (v && typeof v === 'object') stack.push(...Object.values(v as Hit))
  }
  return null
}

/** Musical key: only when the hit really carries one. Never inferred. */
function musicalKey(hit: Hit): string | null {
  const m = obj(hit.metadata)
  return str(m.key) ?? str(m.musicalKey) ?? str(m.musical_key) ?? str(hit.key) ?? str(hit.musicalKey) ?? null
}

function peaks(hit: Hit): number[] | null {
  const m = obj(hit.metadata)
  for (const v of [hit.waveform, m.waveform, hit.waveformData, hit.peaks]) {
    const raw = typeof v === 'string' ? safeJson(v) : v
    if (Array.isArray(raw) && raw.length > 8 && raw.every((x) => typeof x === 'number')) {
      const max = Math.max(...raw.map(Math.abs)) || 1
      return raw.map((x) => Math.abs(x) / max)
    }
  }
  return null
}

function safeJson(s: string): unknown {
  try {
    return JSON.parse(s)
  } catch {
    return null
  }
}

function parse(hit: Hit): Beat | null {
  const id = str(hit.V2ID) ?? str(hit.v2Id) ?? str(hit.objectID)
  const title = str(hit.title) ?? str(obj(hit.metadata).title)
  if (!id || !title) return null
  const sizes = obj(obj(hit.artwork).sizes)
  const m = obj(hit.metadata)
  const tags = [...list(m.tags), ...list(m.genres)]
  return {
    id,
    title,
    artwork: str(sizes.medium) ?? str(sizes.original) ?? str(obj(hit.artwork).url) ?? '',
    bpm: num(m.bpm) ?? num(hit.bpm),
    key: musicalKey(hit),
    tags: [...new Set(tags.map((t) => t.toLowerCase()))],
    released: num(hit.releaseDate) ?? num(hit.release_date) ?? num(hit.releasedAt) ?? num(m.releaseDate) ?? 0,
    url: trackUrl(hit),
    price: num(hit.price) ?? num(obj(hit.pricing).startingPrice) ?? num(m.price),
    peaks: peaks(hit),
    preview: PREVIEW_URL(id),
  }
}

export async function fetchBeats(signal?: AbortSignal): Promise<Beat[]> {
  const hosts = [`${ALGOLIA_APP_ID.toLowerCase()}-dsn.algolia.net`, `${ALGOLIA_APP_ID.toLowerCase()}-1.algolianet.com`]
  const body = JSON.stringify({ query: '', hitsPerPage: 200, facetFilters: [[`profile.memberId:${BEATSTARS_MEMBER_ID}`]] })
  let lastErr: unknown = null
  for (const host of hosts) {
    try {
      const res = await fetch(`https://${host}/1/indexes/${ALGOLIA_INDEX}/query`, {
        method: 'POST',
        signal,
        headers: {
          'X-Algolia-Application-Id': ALGOLIA_APP_ID,
          'X-Algolia-API-Key': ALGOLIA_SEARCH_KEY,
          'Content-Type': 'application/json',
        },
        body,
      })
      if (!res.ok) throw new Error(`algolia ${res.status}`)
      const data = (await res.json()) as { hits?: Hit[] }
      const beats = (data.hits ?? []).map(parse).filter((b): b is Beat => !!b)
      beats.sort((a, b) => b.released - a.released)
      return beats
    } catch (e) {
      if (signal?.aborted) throw e
      lastErr = e
      // a 4xx is an answer, not an outage: don't retry it on another host
      if (e instanceof Error && /algolia 4\d\d/.test(e.message)) break
    }
  }
  throw lastErr ?? new Error('feed unavailable')
}
