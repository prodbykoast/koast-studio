import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { DEFAULTS, type SiteContent } from './defaults.ts'
import { mergeContent } from './merge.ts'

const ContentContext = createContext<SiteContent>(DEFAULTS)

export function useContent() {
  return useContext(ContentContext)
}

/**
 * Fetch admin overrides from /api/content. Any failure (no Functions, no D1, offline,
 * dev server answering with index.html) resolves to {} so the built-in defaults are used.
 */
export async function loadOverrides(timeoutMs = 2500): Promise<unknown> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch('/api/content', { signal: ctrl.signal, headers: { Accept: 'application/json' } })
    if (!res.ok || !(res.headers.get('Content-Type') ?? '').includes('application/json')) return {}
    return await res.json()
  } catch {
    return {}
  } finally {
    clearTimeout(timer)
  }
}

export function ContentProvider({ fetchOverrides, children }: { fetchOverrides: boolean; children: ReactNode }) {
  // Never block the first paint on the network: start from defaults, merge overrides when they land.
  const [overrides, setOverrides] = useState<unknown>({})
  useEffect(() => {
    if (!fetchOverrides) return
    let alive = true
    loadOverrides().then((o) => {
      if (alive) setOverrides(o)
    })
    return () => {
      alive = false
    }
  }, [fetchOverrides])
  const content = useMemo(() => mergeContent(overrides), [overrides])

  // Favicon override (index.html ships /favicon.ico).
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
    if (link && link.getAttribute('href') !== content.settings.favicon) link.setAttribute('href', content.settings.favicon)
  }, [content.settings.favicon])

  return <ContentContext.Provider value={content}>{children}</ContentContext.Provider>
}
