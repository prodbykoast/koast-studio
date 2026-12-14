import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { useContent, useContentReady } from '../content/ContentContext.tsx'
import { setupAnalytics, trackPageView, trackPlay } from '../analytics.ts'
import { audioEngine } from '../beats/engine.ts'
import { loadedCatalog } from '../beats/useCatalog.ts'
import { splitTitle } from '../beats/format.ts'

/** Tags from admin settings, page views per route, one play event per beat per visit. Renders nothing. */
export default function Analytics() {
  const ready = useContentReady()
  const { settings } = useContent()
  const { ga4Id, metaPixelId, googleAdsId, googleAdsCheckoutLabel } = settings
  const { pathname } = useLocation()

  // wait for saved settings, so the first page view goes out with the real IDs
  useEffect(() => {
    if (ready) setupAnalytics({ ga4Id, metaPixelId, googleAdsId, googleAdsCheckoutLabel })
  }, [ready, ga4Id, metaPixelId, googleAdsId, googleAdsCheckoutLabel])

  useEffect(() => {
    if (ready) trackPageView(pathname)
  }, [ready, pathname])

  // only watches the engine: never calls it
  useEffect(() => {
    const engine = audioEngine()
    const sent = new Set<string>()
    return engine.subscribe(() => {
      const id = engine.track?.id
      if (!engine.playing || !id || sent.has(id)) return
      sent.add(id)
      const beat = loadedCatalog()?.beats.find((b) => b.id === id)
      trackPlay({ id, name: beat ? splitTitle(beat.title).name : undefined })
    })
  }, [])

  return null
}
