/**
 * Writes one page's metadata into the built index.html <head>, as plain string work so the same
 * code runs at build (vite.config.ts) and in Pages Functions (functions/beats/[slug].ts).
 * Every tag it touches must exist in the template: a miss throws instead of shipping wrong meta.
 */
import { OG_IMAGE, SITE, siteGraph, type PageMeta } from './seo.ts'

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const json = (data: unknown) => JSON.stringify(data).replace(/</g, '\\u003c')
export const ldScript = (data: unknown) => `<script type="application/ld+json">${json(data)}</script>`

/**
 * Replace the first match of `re`. `value` is literal text: `$1` stands for the first group and
 * nothing else is special, so a "$19.99" in a description stays "$19.99". (A string replacement
 * would read "$19" as group 1 + "9" and paste the tag's own opening text into the attribute.)
 */
function swap(html: string, re: RegExp, value: string) {
  if (!re.test(html)) throw new Error(`seo: tag not found in template: ${re}`)
  return html.replace(re, (...m: string[]) => (value.startsWith('$1') ? m[1] + value.slice(2) : value))
}

export type HeadOptions = {
  /** keep the home-only hero preloads */
  home?: boolean
  /** extra JSON-LD graphs for this page */
  graphs?: unknown[]
  /** raw HTML appended to <head> (e.g. embedded page data) */
  extra?: string
  /** the page's largest image (its LCP): fetched with the HTML instead of after the app boots */
  preloadImage?: string
}

export function renderHead(template: string, page: PageMeta, opts: HeadOptions = {}) {
  const url = `${SITE}${page.path}`
  const image = page.image ?? OG_IMAGE
  let html = template
  html = swap(html, /<title>[^<]*<\/title>/, `<title>${esc(page.title)}</title>`)
  html = swap(html, /(<meta name="description" content=")[^"]*/, `$1${esc(page.description)}`)
  html = swap(html, /(<meta property="og:title" content=")[^"]*/, `$1${esc(page.shareTitle ?? page.title)}`)
  html = swap(html, /(<meta property="og:description" content=")[^"]*/, `$1${esc(page.description)}`)
  html = swap(html, /(<meta property="og:url" content=")[^"]*/, `$1${url}`)
  html = swap(html, /(<meta property="og:type" content=")[^"]*/, `$1${esc(page.ogType ?? 'website')}`)
  html = swap(html, /(<meta property="og:image" content=")[^"]*/, `$1${esc(image)}`)
  html = swap(html, /(<meta property="og:image:alt" content=")[^"]*/, `$1${esc(page.imageAlt ?? 'koast.studio logo')}`)
  html = swap(html, /(<meta name="twitter:title" content=")[^"]*/, `$1${esc(page.shareTitle ?? page.title)}`)
  html = swap(html, /(<meta name="twitter:description" content=")[^"]*/, `$1${esc(page.description)}`)
  html = swap(html, /(<meta name="twitter:image" content=")[^"]*/, `$1${esc(image)}`)
  // the 1200x630 size only describes the default card image
  if (page.image) html = html.replace(/\s*<meta property="og:image:(width|height)" content="[^"]*" \/>/g, '')
  if (page.noindex) {
    html = swap(html, /\s*<link rel="canonical" href="[^"]*" \/>/, '')
    html = html.replace('</head>', () => '    <meta name="robots" content="noindex" />\n  </head>')
  } else {
    html = swap(html, /(<link rel="canonical" href=")[^"]*/, `$1${url}`)
  }
  // hero poster + logo preloads only matter on the home page
  if (!opts.home) html = html.replace(/\s*<!-- home-only -->[\s\S]*?<!-- \/home-only -->/, '')
  html = swap(html, /(<script type="application\/ld\+json" id="ld-site">)[\s\S]*?<\/script>/, `$1${json(siteGraph())}</script>`)
  const preload = opts.preloadImage ? `<link rel="preload" as="image" href="${esc(opts.preloadImage)}" fetchpriority="high" />` : ''
  const add = [preload, ...(opts.graphs ?? []).map(ldScript), opts.extra ?? ''].filter(Boolean)
  if (add.length) html = html.replace('</head>', () => `    ${add.join('\n    ')}\n  </head>`)
  return html
}

/** Beat data embedded in a beat page, so the app can render it before (or without) the feed. */
export const embedBeat = (data: unknown) => `<script type="application/json" id="koast-beat">${json(data)}</script>`
