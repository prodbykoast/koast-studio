// GET /api/preview/<beat id>: the beat's preview audio from our own origin.
// Why our origin: iOS Safari only plays <audio> from a host that answers byte ranges, and Web Audio
// (seamless loops) needs to read the file, which a cross-origin host has to allow with CORS.
//
// Where the audio comes from, looked up live for this beat on every miss (never a stale snapshot):
//   1. the track's `bundle.stream.url`, when BeatStars serves it and it really is audio
//   2. otherwise its `bundle.hls.url`, the transcoded stream BeatStars' own player uses, joined into
//      one file. Some tracks' stream.url is the raw upload (.wav / tagged MP3) that BeatStars refuses
//      publicly (403): those only play through HLS.
// Only Koast's own tracks, only from BeatStars' hosts (no open proxy). Only good audio is cached.
import { ALGOLIA_APP_ID, ALGOLIA_INDEX, ALGOLIA_SEARCH_KEY, BEATSTARS_MEMBER_ID } from '../../../src/beats/feed'
import { getCatalog } from '../../_lib/catalog'
import type { Env } from '../../_lib/env'
import { fromHls, MIME, normalize, sniff, type Audio } from '../../_lib/hls'
import { rangeResponse } from '../../_lib/range'

const HOSTS = new Set(['content.beatstars.com', 'main.v2.beatstars.com', 'stream.beatstars.com'])
const MAX = 25 * 1024 * 1024
const BASE = {
  'Cache-Control': 'public, max-age=86400',
  'X-Content-Type-Options': 'nosniff',
}

const allowed = (u: string) => {
  try {
    const x = new URL(u)
    return x.protocol === 'https:' && HOSTS.has(x.hostname)
  } catch {
    return false
  }
}

const get = (url: string) =>
  fetch(url, { headers: { accept: 'audio/mpeg,audio/*;q=0.9,application/vnd.apple.mpegurl;q=0.8,*/*;q=0.5' }, signal: AbortSignal.timeout(15000) })

type Sources = { stream: string | null; hls: string | null }

/** The track's audio URLs, live from the BeatStars index (the same one the site reads). */
async function live(id: string): Promise<Sources | null> {
  const app = ALGOLIA_APP_ID.toLowerCase()
  for (const host of [`${app}-dsn.algolia.net`, `${app}-1.algolianet.com`]) {
    try {
      const res = await fetch(`https://${host}/1/indexes/${ALGOLIA_INDEX}/${encodeURIComponent(id)}?attributesToRetrieve=bundle,memberId,profile`, {
        headers: { 'X-Algolia-Application-Id': ALGOLIA_APP_ID, 'X-Algolia-API-Key': ALGOLIA_SEARCH_KEY },
        signal: AbortSignal.timeout(4000),
      })
      if (res.status === 404) return null
      if (!res.ok) continue
      const hit = (await res.json()) as { memberId?: string; profile?: { memberId?: string }; bundle?: { stream?: { url?: string }; hls?: { url?: string } } }
      if ((hit.memberId ?? hit.profile?.memberId) !== BEATSTARS_MEMBER_ID) return null
      return { stream: hit.bundle?.stream?.url ?? null, hls: hit.bundle?.hls?.url ?? null }
    } catch {
      // next host
    }
  }
  throw new Error('index unreachable')
}

async function direct(url: string): Promise<Audio | null> {
  if (!allowed(url)) return null
  try {
    const up = await get(url)
    if (!up.ok) return null
    const body = await up.arrayBuffer()
    if (!body.byteLength || body.byteLength > MAX) return null
    const kind = sniff(new Uint8Array(body, 0, Math.min(body.byteLength, 4096)))
    if (kind === 'mp3' || kind === 'aac' || kind === 'mp4' || kind === 'wav') return normalize({ body, type: MIME[kind] })
    return null
  } catch {
    return null
  }
}

async function resolve(id: string, env: Env, waitUntil: (p: Promise<unknown>) => void, origin: string): Promise<Audio | 'unknown' | null> {
  let src: Sources | null
  try {
    src = await live(id)
  } catch {
    // index down: fall back to the catalog's copy of the stream URL
    try {
      const catalog = await getCatalog(env, waitUntil, origin)
      const beat = catalog.beats.find((b) => b.id === id)
      src = beat?.preview ? { stream: beat.preview, hls: null } : null
    } catch {
      src = null
    }
  }
  if (!src) return 'unknown'
  if (src.stream) {
    const a = await direct(src.stream)
    if (a) return a
  }
  if (src.hls && allowed(src.hls)) {
    try {
      const a = await fromHls(src.hls, get, allowed)
      if (a && a.body.byteLength) return a
    } catch {
      // fall through
    }
  }
  return null
}

async function serve({ request, env, params, waitUntil }: Parameters<PagesFunction<Env>>[0], head: boolean) {
  const url = new URL(request.url)
  const id = String(params.id ?? '')
  if (!/^[A-Za-z0-9_-]{2,40}$/.test(id)) return new Response('not found', { status: 404 })

  const key = new Request(`${url.origin}/__preview/v2/${id}`)
  const cache = (caches as unknown as { default: Cache }).default
  let hit: Response | undefined
  try {
    hit = await cache.match(key)
  } catch {
    hit = undefined
  }
  let audio: Audio
  if (hit) {
    audio = { body: await hit.arrayBuffer(), type: hit.headers.get('Content-Type') ?? MIME.mp3 }
  } else {
    const got = await resolve(id, env, waitUntil, url.origin)
    if (got === 'unknown') return new Response('not found', { status: 404 })
    if (!got) return new Response('preview unavailable', { status: 502, headers: { 'Cache-Control': 'no-store' } })
    audio = got
    waitUntil(cache.put(key, new Response(audio.body.slice(0), { headers: { ...BASE, 'Content-Type': audio.type } })).catch(() => {}))
  }
  return rangeResponse(audio.body, request.headers.get('range'), { ...BASE, 'Content-Type': audio.type }, head)
}

export const onRequestGet: PagesFunction<Env> = (ctx) => serve(ctx, false)
export const onRequestHead: PagesFunction<Env> = (ctx) => serve(ctx, true)
