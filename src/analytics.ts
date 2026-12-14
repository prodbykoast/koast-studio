// Ad / analytics tags, off until an ID is saved in /admin settings. Nothing loads, nothing is sent,
// while every ID is empty. IDs are checked against their real formats before they touch a script
// URL, so a typo in admin can never inject anything. No tags on /admin.

type Settings = { ga4Id: string; metaPixelId: string; googleAdsId: string; googleAdsCheckoutLabel: string }
type Fn = (...args: unknown[]) => void
type W = Window & { dataLayer?: unknown[]; gtag?: Fn; fbq?: Fn & { queue?: unknown[]; loaded?: boolean; version?: string; push?: Fn; callMethod?: Fn }; _fbq?: unknown }

export const ID_FORMAT = {
  ga4Id: /^G-[A-Z0-9]{4,16}$/,
  metaPixelId: /^\d{6,20}$/,
  googleAdsId: /^AW-\d{6,14}$/,
  googleAdsCheckoutLabel: /^[A-Za-z0-9_-]{4,64}$/,
} as const

const clean = (v: string, re: RegExp) => (re.test(v.trim()) ? v.trim() : '')

let ga4 = ''
let ads = ''
let adsLabel = ''
let pixel = ''
let gtagLoaded = false
let pixelLoaded = false

function loadScript(src: string) {
  const s = document.createElement('script')
  s.async = true
  s.src = src
  document.head.appendChild(s)
}

/** Turn tags on for whichever IDs are valid. Safe to call again when settings change. */
export function setupAnalytics(s: Settings) {
  if (typeof window === 'undefined' || location.pathname.startsWith('/admin')) return
  const w = window as W
  ga4 = clean(s.ga4Id, ID_FORMAT.ga4Id)
  ads = clean(s.googleAdsId, ID_FORMAT.googleAdsId)
  adsLabel = ads ? clean(s.googleAdsCheckoutLabel, ID_FORMAT.googleAdsCheckoutLabel) : ''
  pixel = clean(s.metaPixelId, ID_FORMAT.metaPixelId)

  const first = ga4 || ads
  if (first && !gtagLoaded) {
    gtagLoaded = true
    w.dataLayer = w.dataLayer || []
    // gtag queues `arguments` objects, not arrays
    w.gtag = function gtag() {
      w.dataLayer!.push(arguments)
    }
    w.gtag('js', new Date())
    loadScript(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(first)}`)
    // page views are sent by trackPageView on every route change (it's a single-page app)
    if (ga4) w.gtag('config', ga4, { send_page_view: false })
    if (ads) w.gtag('config', ads, { send_page_view: false })
  }

  if (pixel && !pixelLoaded) {
    pixelLoaded = true
    // Meta's base snippet, unminified
    type Fbq = NonNullable<W['fbq']>
    const fbq = function (...args: unknown[]) {
      if (fbq.callMethod) fbq.callMethod(...args)
      else fbq.queue!.push(args)
    } as Fbq
    fbq.queue = []
    fbq.loaded = true
    fbq.version = '2.0'
    fbq.push = fbq
    w.fbq = fbq
    if (!w._fbq) w._fbq = fbq
    loadScript('https://connect.facebook.net/en_US/fbevents.js')
    w.fbq('init', pixel)
  }
}

export function trackPageView(path: string) {
  if (typeof window === 'undefined') return
  const w = window as W
  if (w.gtag && (ga4 || ads)) w.gtag('event', 'page_view', { page_path: path, page_location: location.href, page_title: document.title })
  if (w.fbq && pixel) w.fbq('track', 'PageView')
}

type Item = { id: string; name?: string; license?: string; price?: number | null }
const items = (list: Item[]) => list.map((i) => ({ item_id: i.id, item_name: i.name, item_variant: i.license, price: i.price ?? undefined }))
const sum = (list: Item[]) => list.reduce((n, i) => n + (i.price ?? 0), 0)

/** A beat started playing (once per beat per visit). */
export function trackPlay(beat: { id: string; name?: string }) {
  const w = window as W
  if (w.gtag && ga4) w.gtag('event', 'beat_play', { send_to: ga4, item_id: beat.id, item_name: beat.name })
  if (w.fbq && pixel) w.fbq('trackCustom', 'BeatPlay', { content_ids: [beat.id], content_name: beat.name, content_type: 'product' })
}

/** A license landed in the cart. */
export function trackAddToCart(item: Item) {
  const w = window as W
  const value = item.price ?? undefined
  if (w.gtag && ga4) w.gtag('event', 'add_to_cart', { send_to: ga4, currency: 'USD', value, items: items([item]) })
  if (w.fbq && pixel) w.fbq('track', 'AddToCart', { content_ids: [item.id], content_name: item.name, content_type: 'product', currency: 'USD', value })
}

/** The checkout button was pressed (BeatStars checkout opens next; purchases happen there). */
export function trackCheckout(list: Item[]) {
  const w = window as W
  const value = sum(list) || undefined
  if (w.gtag && ga4) w.gtag('event', 'begin_checkout', { send_to: ga4, currency: 'USD', value, items: items(list) })
  if (w.gtag && ads && adsLabel) w.gtag('event', 'conversion', { send_to: `${ads}/${adsLabel}`, currency: 'USD', value })
  if (w.fbq && pixel) w.fbq('track', 'InitiateCheckout', { content_ids: list.map((i) => i.id), content_type: 'product', currency: 'USD', value, num_items: list.length })
}

/** A buy link out to BeatStars (no cart on this beat). */
export function trackBuyLink(beat: { id: string; name?: string }) {
  const w = window as W
  if (w.gtag && ga4) w.gtag('event', 'buy_link_click', { send_to: ga4, item_id: beat.id, item_name: beat.name })
  if (w.fbq && pixel) w.fbq('trackCustom', 'BuyLinkClick', { content_ids: [beat.id], content_name: beat.name })
}
