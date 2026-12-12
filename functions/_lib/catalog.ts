import { fetchBeats, type Beat } from '../../src/beats/feed'
import type { Env } from './env'

/**
 * The beat catalog on the server, never empty while any copy exists:
 *   1. edge cache (5 min), so a burst of page views is one feed call
 *   2. the live BeatStars feed (4s budget); on success the copy in D1 is refreshed
 *   3. the last good copy in D1
 *   4. /beats-snapshot.json from the deploy
 */
export type Source = 'cache' | 'live' | 'd1' | 'snapshot'
const CACHE_KEY = 'https://koast.studio/__catalog/v1'
const TTL = 300

const valid = (v: unknown): v is Beat[] => Array.isArray(v) && v.length > 0 && v.every((b) => b && typeof (b as Beat).id === 'string')

export async function getCatalog(env: Env, wait: (p: Promise<unknown>) => void, origin: string): Promise<{ beats: Beat[]; source: Source }> {
  const cache = (caches as unknown as { default: Cache }).default
  try {
    const hit = await cache.match(CACHE_KEY)
    if (hit) {
      const beats = (await hit.json()) as unknown
      if (valid(beats)) return { beats, source: 'cache' }
    }
  } catch {
    // no cache (local dev) or a bad entry: carry on
  }

  try {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 4000)
    const beats = await fetchBeats(ctrl.signal).finally(() => clearTimeout(timer))
    if (valid(beats)) {
      const body = JSON.stringify(beats)
      wait(cache.put(CACHE_KEY, new Response(body, { headers: { 'Cache-Control': `max-age=${TTL}`, 'Content-Type': 'application/json' } })).catch(() => {}))
      if (env.DB)
        wait(
          env.DB.prepare('INSERT INTO beats_cache (id, beats, updated_at) VALUES (1, ?1, ?2) ON CONFLICT(id) DO UPDATE SET beats = ?1, updated_at = ?2')
            .bind(body, new Date().toISOString())
            .run()
            .catch((e: unknown) => console.warn('[catalog] d1 save failed', e)),
        )
      return { beats, source: 'live' }
    }
  } catch (e) {
    console.warn('[catalog] live feed failed', e)
  }

  if (env.DB) {
    try {
      const row = await env.DB.prepare('SELECT beats FROM beats_cache WHERE id = 1').first<{ beats: string }>()
      const beats = row ? (JSON.parse(row.beats) as unknown) : null
      if (valid(beats)) return { beats, source: 'd1' }
    } catch (e) {
      console.warn('[catalog] d1 read failed', e)
    }
  }

  const res = await env.ASSETS.fetch(new URL('/beats-snapshot.json', origin))
  const data = (await res.json()) as { beats?: unknown }
  if (valid(data.beats)) return { beats: data.beats, source: 'snapshot' }
  throw new Error('no beat catalog available')
}
