// GET/HEAD /media/* streams admin uploads from R2, with Range support (needed for <video>, esp. Safari).
import type { Env } from '../_lib/env'

const KEY_RE = /^(video|image|favicon)\/[A-Za-z0-9._-]+$/

export const onRequest: PagesFunction<Env> = async ({ request, env, params }) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('method not allowed', { status: 405 })
  if (!env.MEDIA_BUCKET) return new Response('not found', { status: 404 })

  const key = (Array.isArray(params.path) ? params.path : [params.path]).join('/')
  if (!KEY_RE.test(key)) return new Response('not found', { status: 404 })

  const object = await env.MEDIA_BUCKET.get(key, { range: request.headers, onlyIf: request.headers })
  if (!object) return new Response('not found', { status: 404 })

  const headers = new Headers()
  object.writeHttpMetadata(headers)
  headers.set('ETag', object.httpEtag)
  headers.set('Accept-Ranges', 'bytes')
  headers.set('Cache-Control', 'public, max-age=31536000, immutable') // keys are unique per upload
  headers.set('X-Content-Type-Options', 'nosniff')

  // Precondition matched (If-None-Match etc.): R2 returns an object without a body.
  if (!('body' in object)) return new Response(null, { status: 304, headers })

  const size = object.size
  let status = 200
  if (request.headers.has('Range') && object.range) {
    const r = object.range as { offset?: number; length?: number; suffix?: number }
    let start: number
    let end: number
    if (r.suffix !== undefined) {
      start = Math.max(0, size - r.suffix)
      end = size - 1
    } else {
      start = r.offset ?? 0
      end = r.length !== undefined ? start + r.length - 1 : size - 1
    }
    headers.set('Content-Range', `bytes ${start}-${end}/${size}`)
    headers.set('Content-Length', String(end - start + 1))
    status = 206
  } else {
    headers.set('Content-Length', String(size))
  }

  return new Response(request.method === 'HEAD' ? null : object.body, { status, headers })
}
