// GET/HEAD /d/<token>/<fileId>: streams one purchased file from the private DELIVERIES_BUCKET, as an attachment.
// Artwork is never served here: it's a cover, shown through its own image-only address (/cover/..., see functions/cover).
// GET/HEAD /d/<token>/license.txt|pdf (first beat), /d/<token>/license-<n>.txt|pdf (beat n), and the short forms
// /d/<token>/pdf|txt, /d/<token>/pdf-<n>|txt-<n>: the license copy
// stored on the sale, built on request (never stored, never public).
// Checked on every request: the token must match a paid sale with access not revoked, and the file must belong
// to that sale. Range requests are supported so big files (stems) can resume.
import type { Env } from '../../_lib/env'
import { canDownload, isDeliverable, itemsOf, nowIso, saleByToken, type FileRow, type SaleRow } from '../../_lib/sales'
import { licenseFilename, licensePdf, licenseText } from '../../_lib/sales-render'

const LICENSE_RE = /^license(?:-(\d{1,2}))?\.(txt|pdf)$/
// the short format addresses the email and the download page link to: /d/<token>/pdf, /txt (beat 1), /pdf-<n>, /txt-<n>.
// Same file, same checks, same generator as license[-n].pdf|txt (formatPath in sales-render)
const FORMAT_RE = /^(pdf|txt)(?:-(\d{1,2}))?$/

async function license(db: D1Database, sale: SaleRow, m: RegExpMatchArray, head: boolean): Promise<Response> {
  const n = m[1] ? Number(m[1]) : 1
  const ext = m[2] as 'txt' | 'pdf'
  const items = await itemsOf(db, sale)
  // "license-1" is spelled "license"; only one name per file
  if (m[1] && n < 2) return NOT_FOUND()
  const item = items[n - 1]
  if (!item) return NOT_FOUND()
  const body = ext === 'pdf' ? licensePdf(sale, item, items) : new TextEncoder().encode(licenseText(sale, item, items))
  return new Response(head ? null : body, {
    status: 200,
    headers: {
      'Content-Type': ext === 'pdf' ? 'application/pdf' : 'text/plain; charset=utf-8',
      'Content-Disposition': disposition(licenseFilename(sale, item, ext)),
      'Content-Length': String(body.byteLength),
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex, nofollow',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

const NOT_FOUND = () =>
  new Response('not found', { status: 404, headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Content-Type': 'text/plain; charset=utf-8' } })

function disposition(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`
}

export const onRequest: PagesFunction<Env> = async ({ request, env, params, waitUntil }) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('method not allowed', { status: 405 })
  if (!env.DB || !env.DELIVERIES_BUCKET) return new Response('downloads unavailable', { status: 503, headers: { 'Cache-Control': 'no-store' } })

  const sale = await saleByToken(env.DB, String(params.token ?? '')).catch(() => null)
  if (!canDownload(sale)) return NOT_FOUND()
  const fileId = String(params.file ?? '')
  const lic = fileId.match(LICENSE_RE)
  if (lic) return license(env.DB, sale, lic, request.method === 'HEAD')
  const fmt = fileId.match(FORMAT_RE)
  if (fmt) return license(env.DB, sale, ['', fmt[2], fmt[1]] as unknown as RegExpMatchArray, request.method === 'HEAD')
  if (!/^f_[0-9a-f]{24}$/.test(fileId)) return NOT_FOUND()
  const file = await env.DB.prepare("SELECT * FROM sale_files WHERE id = ?1 AND sale_id = ?2 AND status = 'ready'").bind(fileId, sale.id).first<FileRow>()
  if (!file) return NOT_FOUND()

  // artwork is display-only (a cover), never a download
  if (!isDeliverable(file)) return NOT_FOUND()

  const object = await env.DELIVERIES_BUCKET.get(file.r2_key, { range: request.headers })
  if (!object || !('body' in object)) return NOT_FOUND()

  const headers = new Headers({
    'Content-Type': file.content_type,
    'Content-Disposition': disposition(file.filename),
    'Cache-Control': 'private, no-store',
    'X-Robots-Tag': 'noindex, nofollow',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'Accept-Ranges': 'bytes',
    ETag: object.httpEtag,
  })
  const total = object.size
  let status = 200
  let first = true
  if (request.headers.has('Range') && object.range) {
    const r = object.range as { offset?: number; length?: number; suffix?: number }
    let start: number
    let end: number
    if (r.suffix !== undefined) {
      start = Math.max(0, total - r.suffix)
      end = total - 1
    } else {
      start = r.offset ?? 0
      end = r.length !== undefined ? start + r.length - 1 : total - 1
    }
    headers.set('Content-Range', `bytes ${start}-${end}/${total}`)
    headers.set('Content-Length', String(end - start + 1))
    status = 206
    first = start === 0
  } else {
    headers.set('Content-Length', String(total))
  }

  // count a download once per fresh start (not per resumed chunk)
  if (request.method === 'GET' && first) {
    waitUntil(env.DB.prepare('UPDATE sale_files SET downloads = downloads + 1, last_download_at = ?1 WHERE id = ?2').bind(nowIso(), file.id).run().catch(() => undefined))
  }
  return new Response(request.method === 'HEAD' ? null : object.body, { status, headers })
}
