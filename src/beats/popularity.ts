import { ALGOLIA_APP_ID, ALGOLIA_INDEX, ALGOLIA_SEARCH_KEY, BEATSTARS_MEMBER_ID } from './feed.ts'

// "most popular" = BeatStars' own per-track counters, read from the same Algolia index the beat
// list comes from (hit.activities: { play, like, sale, ... }). Plays rank first, sales break ties.
// Nothing is estimated: if these counts can't be read, the sort is not offered at all.

export type Popularity = { plays: number; sales: number }

const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null)

export async function fetchPopularity(signal?: AbortSignal): Promise<Map<string, Popularity>> {
  const res = await fetch(`https://${ALGOLIA_APP_ID.toLowerCase()}-dsn.algolia.net/1/indexes/${ALGOLIA_INDEX}/query`, {
    method: 'POST',
    signal,
    headers: { 'X-Algolia-Application-Id': ALGOLIA_APP_ID, 'X-Algolia-API-Key': ALGOLIA_SEARCH_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: '',
      hitsPerPage: 200,
      facetFilters: [[`profile.memberId:${BEATSTARS_MEMBER_ID}`]],
      attributesToRetrieve: ['objectID', 'activities'],
      attributesToHighlight: [],
    }),
  })
  if (!res.ok) throw new Error(`algolia ${res.status}`)
  const data = (await res.json()) as { hits?: { objectID?: string; activities?: Record<string, unknown> }[] }
  const map = new Map<string, Popularity>()
  for (const h of data.hits ?? []) {
    const plays = n(h.activities?.play)
    if (!h.objectID || plays == null) continue
    map.set(h.objectID, { plays, sales: n(h.activities?.sale) ?? 0 })
  }
  if (!map.size) throw new Error('no popularity data')
  return map
}
