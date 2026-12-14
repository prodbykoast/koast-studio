import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { DEFAULTS } from './src/content/defaults.ts'
import { fetchBeats, type Beat } from './src/beats/feed.ts'
import { related, slugMap } from './src/beats/catalog.ts'
import { beatGraph, beatMeta, kitGraph, kitMeta, musicGraph, PAGES, SITE, type PageMeta } from './src/seo.ts'
import { embedBeat, renderHead } from './src/seoHtml.ts'

/** Live feed for the build, else the snapshot in the repo. Never throws: a build must not depend on BeatStars. */
async function buildCatalog(): Promise<{ beats: Beat[]; live: boolean }> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 10_000)
  try {
    const beats = await fetchBeats(ctrl.signal)
    if (beats.length) return { beats, live: true }
  } catch (e) {
    console.warn(`[seo] live feed unavailable at build (${e instanceof Error ? e.message : e}), using public/beats-snapshot.json`)
  } finally {
    clearTimeout(timer)
  }
  const file = 'public/beats-snapshot.json'
  const beats = existsSync(file) ? ((JSON.parse(readFileSync(file, 'utf8')) as { beats?: Beat[] }).beats ?? []) : []
  return { beats, live: false }
}

/**
 * Build-time SEO: one static HTML file per public route with that route's title, description,
 * canonical, OG/Twitter tags and JSON-LD already in <head> (Cloudflare Pages serves /beats from
 * beats.html; a URL with no file gets 404.html, status 404, which still boots the app). That includes a page for
 * every beat in the feed (beats/<slug>.html, also carrying the beat's data for an instant first
 * render), sitemap.xml and robots.txt. At runtime functions/beats/[slug].ts and
 * functions/sitemap.xml.ts serve the same from the live feed, so new uploads appear without a deploy;
 * these files are what crawlers get if Functions aren't deployed.
 */
function seo(): Plugin {
  let outDir = 'dist'
  return {
    name: 'koast-seo',
    apply: 'build',
    configResolved(c) {
      outDir = c.build.outDir
    },
    async closeBundle() {
      const out = (p: string, body: string) => {
        const f = join(outDir, p)
        mkdirSync(dirname(f), { recursive: true })
        writeFileSync(f, body)
      }
      const template = readFileSync(join(outDir, 'index.html'), 'utf8')
      const { beats, live } = await buildCatalog()
      if (live) out('beats-snapshot.json', JSON.stringify({ at: new Date().toISOString(), beats }) + '\n')
      const slugs = slugMap(beats)

      type R = { file: string; page: PageMeta; home?: boolean; graphs?: unknown[]; extra?: string; preloadImage?: string; lastmod?: string }
      const routes: R[] = [
        { file: 'index.html', page: PAGES.home, home: true },
        { file: 'beats.html', page: PAGES.beats },
        ...beats.map((b) => {
          const slug = slugs.get(b.id)!
          return {
            file: `beats/${slug}.html`,
            page: beatMeta(b, slug),
            graphs: [beatGraph(b, slug)],
            preloadImage: b.artwork || undefined,
            extra: embedBeat({ slug, beat: b, related: related(b, beats, 5).map((r) => ({ slug: slugs.get(r.id), beat: r })) }),
            lastmod: b.released ? new Date(b.released > 1e12 ? b.released : b.released * 1000).toISOString().slice(0, 10) : undefined,
          }
        }),
        { file: 'sounds.html', page: PAGES.sounds },
        ...DEFAULTS.sounds.kits.map((k) => ({ file: `${kitMeta(k).path.slice(1)}.html`, page: kitMeta(k), graphs: [kitGraph(k)] })),
        { file: 'music.html', page: PAGES.music, graphs: [musicGraph()] },
        { file: 'about.html', page: PAGES.about },
        { file: 'contact.html', page: PAGES.contact },
        { file: 'privacy.html', page: PAGES.privacy },
      ]
      for (const r of routes) out(r.file, renderHead(template, r.page, r))
      // any URL with no file: a real 404 (noindex) instead of the home page with status 200.
      // The app still boots from it and shows its not-found page.
      out('404.html', renderHead(template, PAGES.notFound))

      // lastmod only where it's known (a beat's release date): a build date on every page is noise
      const prio = (p: string) => (p === '/' ? '1.0' : p === '/beats' ? '0.9' : p.startsWith('/beats/') ? '0.8' : p.startsWith('/sounds/') ? '0.6' : p === '/privacy' ? '0.3' : '0.7')
      out(
        'sitemap.xml',
        `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${routes
          .map((r) => `  <url><loc>${SITE}${r.page.path}</loc>${r.lastmod ? `<lastmod>${r.lastmod}</lastmod>` : ''}<priority>${prio(r.page.path)}</priority></url>`)
          .join('\n')}\n</urlset>\n`,
      )
      // the catalog and site copy endpoints stay crawlable: Google renders pages with them
      out('robots.txt', `User-agent: *\nAllow: /\nAllow: /api/beats\nAllow: /api/content\nDisallow: /admin\nDisallow: /api/\n\nSitemap: ${SITE}/sitemap.xml\n`)
      console.log(`[seo] ${routes.length} pages (${beats.length} beats, ${live ? 'live feed' : 'snapshot'}), sitemap.xml, robots.txt`)
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), seo()],
  // hashed build files get their own folder so they can be cached forever (public/_headers);
  // /assets keeps the hand-named images and video from public/
  build: { assetsDir: 'static' },
})
