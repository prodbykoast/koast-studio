// GET /beats/<slug>: the beat's page with its own title, description, canonical, OG/Twitter tags and
// JSON-LD in the HTML, from the live catalog, so crawlers and link previews see it without JS and a
// new upload has a page the moment it is in the feed. The body is the normal app (built /beats page).
import { findBySlug, related, slugMap } from '../../src/beats/catalog'
import { beatGraph, beatMeta, PAGES } from '../../src/seo'
import { embedBeat, renderHead } from '../../src/seoHtml'
import { getCatalog } from '../_lib/catalog'
import type { Env } from '../_lib/env'

export const onRequestGet: PagesFunction<Env> = async ({ request, env, params, waitUntil }) => {
  const url = new URL(request.url)
  const raw = String(params.slug ?? '')
  const slug = raw.toLowerCase().replace(/\.html$/, '')
  if (!slug) return Response.redirect(new URL(`/beats${url.search}`, url.origin).toString(), 301)
  // one URL per beat: /beats/ALL-FOR-ME and /beats/all-for-me.html go to /beats/all-for-me
  if (raw !== slug) return Response.redirect(new URL(`/beats/${slug}${url.search}`, url.origin).toString(), 301)
  const tpl = await env.ASSETS.fetch(new URL('/beats', url.origin))
  const template = await tpl.text()
  const html = (body: string, status: number, source: string) =>
    new Response(body, {
      status,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        // browsers revalidate; the edge keeps it 5 minutes (same as the catalog cache)
        'Cache-Control': 'public, max-age=0, s-maxage=300',
        'X-Catalog-Source': source,
      },
    })

  try {
    const { beats, source } = await getCatalog(env, waitUntil, url.origin)
    const beat = findBySlug(beats, slug)
    if (!beat) return html(renderHead(template, { ...PAGES.notFound, path: url.pathname }), 404, source)
    const slugs = slugMap(beats)
    const canonical = slugs.get(beat.id)!
    if (canonical !== slug) return Response.redirect(new URL(`/beats/${canonical}`, url.origin).toString(), 301)
    return html(renderHead(template, beatMeta(beat, canonical), { graphs: [beatGraph(beat, canonical)], preloadImage: beat.artwork || undefined, extra: embedBeat({ slug: canonical, beat, related: related(beat, beats, 5).map((r) => ({ slug: slugs.get(r.id), beat: r })) }) }), 200, source)
  } catch (e) {
    // no catalog at all: hand over the built page (prerendered at deploy) or the app shell
    console.warn('[beats/slug] catalog unavailable', e)
    const pre = await env.ASSETS.fetch(new URL(`/beats/${slug}`, url.origin))
    return pre.ok ? pre : html(template, 200, 'none')
  }
}
