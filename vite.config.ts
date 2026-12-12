import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { DEFAULTS } from './src/content/defaults.ts'
import { PAGES, SITE, kitGraph, kitMeta, musicGraph, siteGraph, type PageMeta } from './src/seo.ts'

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const ld = (data: unknown) => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`

/** Swap one tag's value, and fail the build if the template lost it (a silent miss would ship wrong meta). */
function swap(html: string, re: RegExp, value: string) {
  if (!re.test(html)) throw new Error(`seo: tag not found in index.html: ${re}`)
  return html.replace(re, value)
}

function pageHtml(template: string, page: PageMeta, opts: { home?: boolean; graphs?: unknown[] } = {}) {
  const url = `${SITE}${page.path}`
  let html = template
  html = swap(html, /<title>[^<]*<\/title>/, `<title>${esc(page.title)}</title>`)
  html = swap(html, /(<meta name="description" content=")[^"]*/, `$1${esc(page.description)}`)
  html = swap(html, /(<link rel="canonical" href=")[^"]*/, `$1${url}`)
  html = swap(html, /(<meta property="og:title" content=")[^"]*/, `$1${esc(page.title)}`)
  html = swap(html, /(<meta property="og:description" content=")[^"]*/, `$1${esc(page.description)}`)
  html = swap(html, /(<meta property="og:url" content=")[^"]*/, `$1${url}`)
  html = swap(html, /(<meta name="twitter:title" content=")[^"]*/, `$1${esc(page.title)}`)
  html = swap(html, /(<meta name="twitter:description" content=")[^"]*/, `$1${esc(page.description)}`)
  // the hero poster + logo are only on the home page: don't make other pages download them first
  if (!opts.home) html = swap(html, /\s*<!-- home-only -->[\s\S]*?<!-- \/home-only -->/, '')
  html = swap(html, /(<script type="application\/ld\+json" id="ld-site">)[\s\S]*?(<\/script>)/, `$1${JSON.stringify(siteGraph()).replace(/</g, '\\u003c')}$2`)
  if (opts.graphs?.length) html = html.replace('</head>', `    ${opts.graphs.map(ld).join('\n    ')}\n  </head>`)
  return html
}

/**
 * Build-time SEO: one static HTML file per public route with that route's title, description,
 * canonical, OG/Twitter tags and JSON-LD already in <head> (Cloudflare Pages serves /beats from
 * beats.html; anything else still falls back to index.html, the SPA), plus sitemap.xml and robots.txt.
 * Kit pages come from the default content; a kit added later in /admin still works through the
 * SPA fallback and gets its tags at runtime (usePageMeta).
 */
function seo(): Plugin {
  let outDir = 'dist'
  return {
    name: 'koast-seo',
    apply: 'build',
    configResolved(c) {
      outDir = c.build.outDir
    },
    closeBundle() {
      const out = (p: string, body: string) => {
        const f = join(outDir, p)
        mkdirSync(dirname(f), { recursive: true })
        writeFileSync(f, body)
      }
      const template = readFileSync(join(outDir, 'index.html'), 'utf8')
      const kits = DEFAULTS.sounds.kits
      const routes: { file: string; page: PageMeta; home?: boolean; graphs?: unknown[] }[] = [
        { file: 'index.html', page: PAGES.home, home: true },
        { file: 'beats.html', page: PAGES.beats },
        { file: 'sounds.html', page: PAGES.sounds },
        ...kits.map((k) => ({ file: `${kitMeta(k).path.slice(1)}.html`, page: kitMeta(k), graphs: [kitGraph(k)] })),
        { file: 'music.html', page: PAGES.music, graphs: [musicGraph()] },
        { file: 'about.html', page: PAGES.about },
        { file: 'contact.html', page: PAGES.contact },
      ]
      for (const r of routes) out(r.file, pageHtml(template, r.page, r))

      const today = new Date().toISOString().slice(0, 10)
      const prio = (p: string) => (p === '/' ? '1.0' : p === '/beats' ? '0.9' : p.startsWith('/sounds/') ? '0.6' : '0.7')
      out(
        'sitemap.xml',
        `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${routes
          .map((r) => `  <url><loc>${SITE}${r.page.path}</loc><lastmod>${today}</lastmod><priority>${prio(r.page.path)}</priority></url>`)
          .join('\n')}\n</urlset>\n`,
      )
      out('robots.txt', `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\n\nSitemap: ${SITE}/sitemap.xml\n`)
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), seo()],
})
