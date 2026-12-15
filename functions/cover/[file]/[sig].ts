// GET/HEAD /cover/<fileId>/<sig>: one beat's cover art (its artwork file), inline, for the download page and the
// receipt email. Image only: never a download, never counted as one. The sig is scoped to this one file of this one
// sale and its current link (see coverSig), so it can't fetch audio, stems, licenses or another sale's files, and it
// stops working when access is revoked, the link is replaced or the artwork is removed or replaced.
// Served as stored (no resizing: Pages Functions have no image transform here); the slot caps it at 20 MB, jpg / png.
import type { Env } from '../../_lib/env'
import { COVER_RE, canDownload, canPreview, coverSig, getSale, inlineImageHeaders, sameString, type FileRow } from '../../_lib/sales'

const NOT_FOUND = () =>
  new Response('not found', { status: 404, headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Content-Type': 'text/plain; charset=utf-8' } })

export const onRequest: PagesFunction<Env> = async ({ request, env, params }) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('method not allowed', { status: 405 })
  if (!env.DB || !env.DELIVERIES_BUCKET || !env.DELIVERY_LINK_SECRET) return NOT_FOUND()
  const fileId = String(params.file ?? '')
  const sig = String(params.sig ?? '').replace(/\.(jpe?g|png)$/i, '')
  if (!/^f_[0-9a-f]{24}$/.test(fileId) || !COVER_RE.test(sig)) return NOT_FOUND()
  const file = await env.DB.prepare("SELECT * FROM sale_files WHERE id = ?1 AND status = 'ready'").bind(fileId).first<FileRow>().catch(() => null)
  if (!file || !canPreview(file)) return NOT_FOUND()
  const sale = await getSale(env.DB, file.sale_id).catch(() => null)
  if (!canDownload(sale)) return NOT_FOUND()
  if (!sameString(sig, await coverSig(env.DELIVERY_LINK_SECRET, sale, file.id))) return NOT_FOUND()
  // the newest artwork on its beat only: a replaced cover's old address stops working
  const newer = await env.DB.prepare(
    "SELECT id FROM sale_files WHERE sale_id = ?1 AND kind = 'artwork' AND status = 'ready' AND COALESCE(item_id, '') = COALESCE(?2, '') AND (created_at > ?3 OR (created_at = ?3 AND id > ?4)) LIMIT 1",
  )
    .bind(file.sale_id, file.item_id ?? null, file.created_at, file.id)
    .first()
    .catch(() => null)
  if (newer) return NOT_FOUND()
  const head = request.method === 'HEAD'
  const img = head ? await env.DELIVERIES_BUCKET.head(file.r2_key) : await env.DELIVERIES_BUCKET.get(file.r2_key)
  if (!img) return NOT_FOUND()
  const h = inlineImageHeaders(file, img.size, img.httpEtag)
  // shown inside mail clients (other origins), so this one image may be embedded cross-origin
  h.set('Cross-Origin-Resource-Policy', 'cross-origin')
  return new Response(head || !('body' in img) ? null : (img as R2ObjectBody).body, { status: 200, headers: h })
}
