// GET /d/<token>: the customer's download page (files and terms per beat, pdf / txt downloads, the landing socials). Shown only while the sale is paid
// and its access isn't revoked; any other state gets the same "link not active" page (404), so an unpaid
// or replaced link reveals nothing.
import type { Env } from '../_lib/env'
import { canDownload, coversFor, isDeliverable, itemsOf, readyFiles, saleByToken } from '../_lib/sales'
import { downloadPage, inactivePage, unavailablePage } from '../_lib/sales-render'
import { siteSocials } from '../_lib/socials'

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
  try {
    const [items, files] = await Promise.all([itemsOf(env.DB, sale), readyFiles(env.DB, sale.id)])
    // artwork is the beat's cover (shown by its scoped image address), not one of the files
    const covers = await coversFor(env.DELIVERY_LINK_SECRET, sale, items, files)
    const socials = await siteSocials(env.DB)
    return new Response(downloadPage(sale, items, files.filter(isDeliverable), token, covers, socials), { status: 200, headers: PRIVATE_HEADERS })
  } catch {
    return new Response(unavailablePage(), { status: 503, headers: PRIVATE_HEADERS })
  }
}
