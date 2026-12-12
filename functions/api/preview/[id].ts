// GET /api/preview/<beat id>: the beat's preview MP3 from our own origin.
// Why: iOS Safari only plays <audio> from a host that answers byte ranges, and Web Audio (seamless
// loops) needs to read the file, which a cross-origin host has to allow with CORS. Serving it from
// koast.studio answers both, whatever the BeatStars file host does. Only beats in the catalog, and
// only from BeatStars' own hosts, are fetched (no open proxy). Whole files are cached at the edge.
import { getCatalog } from '../../_lib/catalog'
import type { Env } from '../../_lib/env'
import { rangeResponse } from '../../_lib/range'

const HOSTS = new Set(['content.beatstars.com', 'main.v2.beatstars.com', 'stream.beatstars.com'])
const MAX = 25 * 1024 * 1024
const HEADERS = {
  'Content-Type': 'audio/mpeg',
  'Cache-Control': 'public, max-age=86400',
  'X-Content-Type-Options': 'nosniff',
}

async function serve({ request, env, params, waitUntil }: Parameters<PagesFunction<Env>>[0], head: boolean) {
  const url = new URL(request.url)
  const id = String(params.id ?? '')
  if (!/^[A-Za-z0-9_-]{2,40}$/.test(id)) return new Response('not found', { status: 404 })

  const key = new Request(`${url.origin}/__preview/v1/${id}`)
  const cache = (caches as unknown as { default: Cache }).default
  let whole = await cache.match(key)
  if (!whole) {
    let catalog
    try {
      catalog = await getCatalog(env, waitUntil, url.origin)
    } catch {
      return new Response('catalog unavailable', { status: 503 })
    }
    const beat = catalog.beats.find((b) => b.id === id)
    if (!beat?.preview) return new Response('not found', { status: 404 })
    let src: URL
    try {
      src = new URL(beat.preview)
    } catch {
      return new Response('not found', { status: 404 })
    }
    if (src.protocol !== 'https:' || !HOSTS.has(src.hostname)) return new Response('not found', { status: 404 })
    let up: Response
    try {
      up = await fetch(src.toString(), { headers: { accept: 'audio/mpeg,audio/*;q=0.9,*/*;q=0.5' } })
    } catch {
      return new Response('preview host unreachable', { status: 502 })
    }
    if (!up.ok) return new Response(`preview ${up.status}`, { status: 502 })
    const buf = await up.arrayBuffer()
    if (!buf.byteLength || buf.byteLength > MAX) return new Response('preview unavailable', { status: 502 })
    whole = new Response(buf, { headers: HEADERS })
    waitUntil(cache.put(key, whole.clone()))
  }
  const body = await whole.arrayBuffer()
  return rangeResponse(body, request.headers.get('range'), HEADERS, head)
}

export const onRequestGet: PagesFunction<Env> = (ctx) => serve(ctx, false)
export const onRequestHead: PagesFunction<Env> = (ctx) => serve(ctx, true)
