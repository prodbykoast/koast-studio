import { useEffect } from 'react'
import { OG_IMAGE, SITE, type PageMeta } from './seo.ts'

function tag(selector: string, create: () => HTMLElement) {
  return (document.head.querySelector(selector) as HTMLElement | null) ?? document.head.appendChild(create())
}
function meta(attr: 'name' | 'property', key: string, content: string) {
  tag(`meta[${attr}="${key}"]`, () => {
    const m = document.createElement('meta')
    m.setAttribute(attr, key)
    return m
  }).setAttribute('content', content)
}

/**
 * Keeps <head> in step with the route on client-side navigation: title, description, canonical,
 * Open Graph and Twitter tags, and noindex for the not-found page. The first load already has the
 * same tags in its static HTML (written per route at build, see vite.config.ts).
 */
export function usePageMeta(page: PageMeta | null) {
  const title = page?.title
  const share = page?.shareTitle ?? page?.title
  const description = page?.description
  const path = page?.path
  const noindex = page?.noindex ?? false
  const image = page?.image ?? OG_IMAGE
  const imageAlt = page?.imageAlt ?? 'koast.studio logo'
  const ogType = page?.ogType ?? 'website'
  useEffect(() => {
    if (!title || !description || !path) return
    const url = `${SITE}${path === '/' ? '/' : path}`
    document.title = title
    meta('name', 'description', description)
    meta('property', 'og:title', share ?? title)
    meta('property', 'og:description', description)
    meta('property', 'og:url', url)
    meta('property', 'og:type', ogType)
    meta('property', 'og:image', image)
    meta('property', 'og:image:alt', imageAlt)
    meta('name', 'twitter:image', image)
    meta('name', 'twitter:title', share ?? title)
    meta('name', 'twitter:description', description)
    const canonical = tag('link[rel="canonical"]', () => Object.assign(document.createElement('link'), { rel: 'canonical' }))
    if (noindex) canonical.remove()
    else canonical.setAttribute('href', url)
    const robots = document.head.querySelector('meta[name="robots"][data-page]')
    if (noindex && !robots) {
      const m = document.createElement('meta')
      m.name = 'robots'
      m.content = 'noindex'
      m.dataset.page = ''
      document.head.appendChild(m)
    } else if (!noindex) robots?.remove()
  }, [title, share, description, path, noindex, image, imageAlt, ogType])
}
