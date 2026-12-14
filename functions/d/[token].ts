// GET /d/<token>: the customer's download page (receipt, files, license). Shown only while the sale is paid
// and its access isn't revoked; any other state gets the same "link not active" page (404), so an unpaid
// or replaced link reveals nothing.
import type { Env } from '../_lib/env'
import { canDownload, readyFiles, saleByToken } from '../_lib/sales'
import { downloadPage, inactivePage, unavailablePage } from '../_lib/sales-render'

const PRIVATE_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
}

export const onRequestGet: PagesFunction<Env> = async ({ env, params }) => {
  if (!env.DB || !env.DELIVERIES_BUCKET) return new Response(unavailablePage(), { status: 503, headers: PRIVATE_HEADERS })
  const token = String(params.token ?? '')
  let sale = null
  try {
    sale = await saleByToken(env.DB, token)
  } catch {
    return new Response(unavailablePage(), { status: 503, headers: PRIVATE_HEADERS })
  }
  if (!canDownload(sale)) return new Response(inactivePage(), { status: 404, headers: PRIVATE_HEADERS })
  const files = await readyFiles(env.DB, sale.id)
  return new Response(downloadPage(sale, files, token), { status: 200, headers: PRIVATE_HEADERS })
}
