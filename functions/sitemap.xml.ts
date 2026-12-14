// GET /sitemap.xml: every public page plus one URL per beat in the live catalog, so a new upload is
// in the sitemap without a deploy. (dist/sitemap.xml from the build is the same list at deploy time.)
import { slugMap } from '../src/beats/catalog'
import { DEFAULTS } from '../src/content/defaults'
import { kitMeta, PAGES, SITE } from '../src/seo'
import { getCatalog } from './_lib/catalog'
import type { Env } from './_lib/env'

export const onRequestGet: PagesFunction<Env> = async ({ request, env, waitUntil }) => {
  const origin = new URL(request.url).origin
  let beats: { path: string; lastmod?: string }[] = []
  try {
    const cat = await getCatalog(env, waitUntil, origin)
    const slugs = slugMap(cat.beats)
    beats = cat.beats.map((b) => ({
      path: `/beats/${slugs.get(b.id)}`,
      lastmod: b.released ? new Date(b.released > 1e12 ? b.released : b.released * 1000).toISOString().slice(0, 10) : undefined,
    }))
  } catch {
    // no catalog: fall back to the built sitemap, which has the beats from deploy time
    return env.ASSETS.fetch(new URL('/sitemap.xml', origin))
  }
  const pages = [
    { path: PAGES.home.path, prio: '1.0' },
    { path: PAGES.beats.path, prio: '0.9' },
    ...beats.map((b) => ({ ...b, prio: '0.8' })),
    { path: PAGES.sounds.path, prio: '0.7' },
    ...DEFAULTS.sounds.kits.map((k) => ({ path: kitMeta(k).path, prio: '0.6' })),
    { path: PAGES.music.path, prio: '0.7' },
    { path: PAGES.about.path, prio: '0.7' },
    { path: PAGES.contact.path, prio: '0.7' },
    { path: PAGES.privacy.path, prio: '0.3' },
  ] as { path: string; prio: string; lastmod?: string }[]
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages
    .map((p) => `  <url><loc>${SITE}${p.path}</loc>${p.lastmod ? `<lastmod>${p.lastmod}</lastmod>` : ''}<priority>${p.prio}</priority></url>`)
    .join('\n')}\n</urlset>\n`
  return new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } })
}
