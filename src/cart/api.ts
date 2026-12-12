// BeatStars guest cart, called straight from the browser the same way BeatStars' own web client does
// (read from their marketplace bundle, app version 3.14.0, and confirmed working from koast.studio on
// Cory's iPhone, Dec 11): POST core.prod.beatstars.net/graphql with App / Version / Uuid / bst-session-id.
// The cart lives on BeatStars, keyed to the Uuid ("GT<uuid>"), so the Uuid is kept in localStorage and
// sent on every call. Checkout = shareCart, which returns a BeatStars checkout URL for that cart.

const ENDPOINT = 'https://core.prod.beatstars.net/graphql'
const APP = 'WEB_MARKETPLACE'
const VERSION = '3.14.0'
const UUID_KEY = 'koast-bs-uuid'
const TAB_KEY = 'koast-bs-tab'
const TITLES_KEY = 'koast-bs-license-titles'
const USED_KEY = 'koast-bs-cart-used'
const TIMEOUT_MS = 12_000

export type Money = { amount: number; currency: string }
export type License = { id: string; title: string; price: number | null; offerOnly: boolean; exclusive: boolean; inCart: boolean }
export type CartItem = { itemId: string; contractId: string; title: string; artwork: string; price: Money | null; salePrice: Money | null; free: boolean }
export type Cart = { quantity: number; items: CartItem[]; gross: Money | null; discount: Money | null; serviceFee: Money | null; tax: Money | null; net: Money | null; message: string }

export const EMPTY_CART: Cart = { quantity: 0, items: [], gross: null, discount: null, serviceFee: null, tax: null, net: null, message: '' }

function uuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  // older Safari: RFC 4122 v4 from getRandomValues
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

function stored(storage: Storage | undefined, key: string): string {
  try {
    const v = storage?.getItem(key)
    if (v) return v
    const fresh = uuid()
    storage?.setItem(key, fresh)
    return fresh
  } catch {
    return (memory[key] ??= uuid()) // private mode with storage blocked: one id for this page load
  }
}
const memory: Record<string, string> = {}

/** The guest id the BeatStars cart is keyed to. Persistent: the same cart comes back on the next visit. */
export const guestId = () => stored(globalThis.localStorage, UUID_KEY)
/** One per browser tab, like BeatStars' own client. */
const tabId = () => stored(globalThis.sessionStorage, TAB_KEY)

/** Has this browser ever used the cart? Visitors who never add anything never call BeatStars. */
export function cartUsed(): boolean {
  try {
    return localStorage.getItem(USED_KEY) === '1'
  } catch {
    return false
  }
}
function markUsed() {
  try {
    localStorage.setItem(USED_KEY, '1')
  } catch {
    // ignore
  }
}

/** What went wrong, kept short enough to read off a phone screenshot ("ref: 500 · ITEM_NOT_FOUND"). */
export class CartError extends Error {
  constructor(
    message: string,
    readonly ref = message,
  ) {
    super(message)
  }
}

type GqlError = { message?: string; path?: unknown; extensions?: { code?: unknown; errorCode?: unknown; statusCode?: unknown; [k: string]: unknown } }

// Logged to the browser console on every failure, so Safari's Web Inspector (or a screenshot of the
// ref line in the UI) shows exactly what BeatStars said.
function logFailure(operationName: string, variables: Record<string, unknown>, info: Record<string, unknown>) {
  console.warn(`[koast cart] ${operationName} failed`, { variables, guest: guestId(), ...info })
}

function refOf(status: number | null, errors: GqlError[] | undefined, fallback: string): string {
  const e = errors?.[0]
  const code = e?.extensions?.errorCode ?? e?.extensions?.code
  const parts = [status && status !== 200 ? String(status) : '', code ? String(code) : '', e?.message ? String(e.message).slice(0, 80) : '']
  return parts.filter(Boolean).join(' · ') || fallback
}

/**
 * One GraphQL call. `key` is the root field we need: if BeatStars returns it alongside errors
 * (a partial result, e.g. one nested field failed), the call still counts as done and the errors are logged.
 */
async function gql<T>(operationName: string, query: string, variables: Record<string, unknown> = {}, key?: string): Promise<T> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
  let status: number | null = null
  try {
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', App: APP, Version: VERSION, Uuid: guestId(), 'bst-session-id': tabId() },
      body: JSON.stringify({ operationName, variables, query }),
    })
    status = res.status
    const text = await res.text()
    let body: { data?: Record<string, unknown> | null; errors?: GqlError[] } | null = null
    try {
      body = JSON.parse(text)
    } catch {
      // not JSON (a gateway or firewall page)
    }
    const errors = body?.errors?.length ? body.errors : undefined
    const data = body?.data ?? null
    const have = data && (key ? data[key] != null : true)
    if (res.ok && have && !errors) return data as T
    if (res.ok && have && errors) {
      logFailure(operationName, variables, { status, partial: true, errors })
      return data as T
    }
    const ref = refOf(status, errors, `http ${status}`)
    logFailure(operationName, variables, { status, errors, body: body ?? text.slice(0, 500), requestId: res.headers.get('x-request-id') ?? res.headers.get('x-amzn-requestid') })
    throw new CartError(errors?.[0]?.message ?? `beatstars ${status}`, ref)
  } catch (e) {
    if (e instanceof CartError) throw e
    const ref = ctrl.signal.aborted ? 'timed out' : `network error${e instanceof Error && e.message ? ` · ${e.message}` : ''}`
    logFailure(operationName, variables, { status, error: String(e) })
    throw new CartError(ref, ref)
  } finally {
    clearTimeout(timer)
  }
}

/** The short ref to show under an error message. */
export const errorRef = (e: unknown) => (e instanceof CartError ? e.ref : e instanceof Error ? e.message : String(e))

// ---- licenses (live, per beat) ----

type RawContract = { id?: unknown; title?: unknown; price?: unknown; offerOnly?: unknown; category?: unknown; status?: unknown; inCart?: unknown }
const LICENSES = `query GetLicensesFromTrack($id: String!) {
  track(id: $id) {
    id
    attachedContracts(page: 0, size: 200) { content { id title price offerOnly category status inCart } }
  }
}`

/** That beat's licenses as BeatStars has them right now: only what exists, with live prices. */
export async function fetchLicenses(trackId: string): Promise<{ itemId: string; licenses: License[] }> {
  const d = await gql<{ track?: { id?: string; attachedContracts?: { content?: RawContract[] } } }>('GetLicensesFromTrack', LICENSES, { id: trackId }, 'track')
  const t = d.track
  if (!t?.id) throw new CartError('beat not found')
  const licenses = (t.attachedContracts?.content ?? [])
    .filter((c) => c && c.id != null && !/^(disabled|inactive|archived|deleted|draft)$/i.test(String(c.status ?? '')))
    .map((c) => {
      const price = typeof c.price === 'number' ? c.price : parseFloat(String(c.price ?? ''))
      return {
        id: String(c.id),
        title: String(c.title ?? 'license').trim(),
        price: Number.isFinite(price) && price > 0 ? price : null,
        offerOnly: c.offerOnly === true,
        exclusive: /exclusive/i.test(String(c.category ?? '')) || /exclusive/i.test(String(c.title ?? '')),
        inCart: c.inCart === true,
      }
    })
    // cheapest first; offer-only (exclusive "make an offer") last
    .sort((a, b) => Number(a.offerOnly) - Number(b.offerOnly) || (a.price ?? Infinity) - (b.price ?? Infinity))
  rememberTitles(licenses)
  return { itemId: t.id, licenses }
}

// The cart only returns a contract id, so keep the license names we've seen for display.
function rememberTitles(list: License[]) {
  try {
    const map = JSON.parse(localStorage.getItem(TITLES_KEY) ?? '{}') as Record<string, string>
    for (const l of list) map[l.id] = l.title
    localStorage.setItem(TITLES_KEY, JSON.stringify(map))
  } catch {
    // ignore
  }
}
export function licenseTitle(contractId: string): string {
  try {
    const t = (JSON.parse(localStorage.getItem(TITLES_KEY) ?? '{}') as Record<string, string>)[contractId]
    if (t) return t
  } catch {
    // ignore
  }
  return 'license'
}

// ---- cart ----

const MONEY = '{ amount currency }'
const CART = `quantity gross ${MONEY} discount ${MONEY} serviceFee ${MONEY} tax ${MONEY} net ${MONEY}
  event { message bulkDiscountRecommendation { message } }
  groups { items { itemId contractId free price ${MONEY} salePrice ${MONEY} details { title artwork { sizes { small } } } } }`

type RawMoney = { amount?: unknown; currency?: unknown } | null | undefined
type RawCart = {
  quantity?: unknown
  gross?: RawMoney
  discount?: RawMoney
  serviceFee?: RawMoney
  tax?: RawMoney
  net?: RawMoney
  event?: { message?: unknown; bulkDiscountRecommendation?: { message?: unknown } | null } | null
  groups?: { items?: { itemId?: unknown; contractId?: unknown; free?: unknown; price?: RawMoney; salePrice?: RawMoney; details?: { title?: unknown; artwork?: { sizes?: { small?: unknown } } } }[] }[]
} | null

const money = (m: RawMoney): Money | null => {
  const amount = typeof m?.amount === 'number' ? m.amount : parseFloat(String(m?.amount ?? ''))
  return Number.isFinite(amount) ? { amount, currency: typeof m?.currency === 'string' && m.currency ? m.currency : 'USD' } : null
}

function toCart(raw: RawCart): Cart {
  if (!raw) return EMPTY_CART
  const items: CartItem[] = (raw.groups ?? []).flatMap((g) =>
    (g.items ?? []).map((i) => ({
      itemId: String(i.itemId ?? ''),
      contractId: String(i.contractId ?? ''),
      title: String(i.details?.title ?? 'beat'),
      artwork: typeof i.details?.artwork?.sizes?.small === 'string' ? i.details.artwork.sizes.small : '',
      price: money(i.price),
      salePrice: money(i.salePrice),
      free: i.free === true,
    })),
  )
  const q = Number(raw.quantity)
  const message = String(raw.event?.bulkDiscountRecommendation?.message ?? '').trim()
  return { quantity: Number.isFinite(q) ? q : items.length, items, gross: money(raw.gross), discount: money(raw.discount), serviceFee: money(raw.serviceFee), tax: money(raw.tax), net: money(raw.net), message }
}

export async function getCart(): Promise<Cart> {
  const d = await gql<{ cart: RawCart }>('getCartMini', `query getCartMini { cart { ${CART} } }`, {}, 'cart')
  return toCart(d.cart)
}

const ADD = `mutation addItemToCartV3($contractId: String, $itemId: String!, $recommId: String) { addItem(contractId: $contractId, itemId: $itemId, recommId: $recommId) { ${CART} } }`
const inCart = (c: Cart, itemId: string, contractId: string) => c.items.some((i) => i.itemId === itemId && i.contractId === contractId)

// ---- cart init ----
// A guest cart has to exist on BeatStars before it takes an add or a share: the first add of a
// session failed with "Cart has yet to be initialized." (Cory's phone, Dec 12). BeatStars' own client
// reads the cart on app start for this. We read it (getCartMini, same Uuid headers) on /beats load and
// before the first add / remove / checkout, and once more, then retry, if BeatStars still says it's missing.

let initialized = false
let initializing: Promise<Cart> | null = null

/** Read the cart once per page so BeatStars has it set up. Concurrent callers share one request. */
export function ensureCart(force = false): Promise<Cart | null> {
  if (initialized && !force) return Promise.resolve(null)
  if (force) initializing = null
  initializing ??= getCart().then(
    (c) => {
      initialized = true
      return c
    },
    (e) => {
      initializing = null
      throw e
    },
  )
  return initializing.catch((e) => {
    console.warn('[koast cart] cart init failed', errorRef(e))
    return null
  })
}

const SUMMARY = 'query getCartSummary { cart { quantity sessionId groups { items { itemId contractId } } } }'
/** Harder re-init after "not initialized": the mini read again plus the summary read BeatStars' own client starts with. */
async function reinit() {
  await Promise.allSettled([ensureCart(true), gql('getCartSummary', SUMMARY, {}, 'cart')])
}

export const notInitialized = (e: unknown) => e instanceof CartError && /(yet to be initiali[sz]ed|not (been )?initiali[sz]ed)/i.test(`${e.message} ${e.ref}`)

/** Run a cart call after init; if BeatStars says the cart isn't initialized, re-init and retry once. */
async function withCart<T>(label: string, call: () => Promise<T>): Promise<T> {
  await ensureCart()
  try {
    return await call()
  } catch (e) {
    if (!notInitialized(e)) throw e
    console.warn(`[koast cart] ${label}: cart not initialized, re-initializing and retrying once`)
    await reinit()
    return await call()
  }
}

export async function addItem(itemId: string, contractId: string): Promise<Cart> {
  markUsed()
  const once = async () => toCart((await gql<{ addItem: RawCart }>('addItemToCartV3', ADD, { itemId, contractId }, 'addItem')).addItem)
  try {
    return await withCart('addItemToCartV3', once)
  } catch (first) {
    // The add can land even when the reply fails. Check the cart before calling it a failure.
    const now = await getCart().catch(() => null)
    if (now && inCart(now, itemId, contractId)) {
      console.warn('[koast cart] addItemToCartV3 errored but the item is in the cart', { itemId, contractId, ref: errorRef(first) })
      return now
    }
    // One retry for a server hiccup (5xx, timeout, network), never for a GraphQL rejection
    // (an "initialized" failure already had its one retry inside withCart).
    if (first instanceof CartError && !notInitialized(first) && /^(5\d\d|timed out|network error)/.test(first.ref)) {
      return await once()
    }
    throw first
  }
}

export async function removeItem(itemId: string): Promise<Cart> {
  const d = await withCart('removeItemFromCartV3', () => gql<{ removeItem: RawCart }>('removeItemFromCartV3', `mutation removeItemFromCartV3($itemId: String!) { removeItem(itemId: $itemId) { ${CART} } }`, { itemId }, 'removeItem'))
  return toCart(d.removeItem)
}

// Only ever send the visitor to BeatStars (beatstars.com or its bsta.rs short links). A URL that comes
// back without a scheme ("www.beatstars.com/...", "bsta.rs/...") is read as https.
function beatstarsUrl(raw: unknown): string | null {
  const v = typeof raw === 'string' ? raw.trim() : ''
  if (!v) return null
  const withScheme = /^https?:\/\//i.test(v) ? v.replace(/^http:/i, 'https:') : v.startsWith('//') ? `https:${v}` : `https://${v}`
  try {
    const u = new URL(withScheme)
    return /(^|\.)(beatstars\.com|bsta\.rs)$/i.test(u.hostname) ? u.href : null
  } catch {
    return null
  }
}

/** BeatStars checkout URL for this guest cart (same Uuid as the adds, so it's the same cart). */
export async function checkoutUrl(): Promise<string> {
  const share = () => gql<{ shareCart?: { fullUrl?: unknown; shortUrl?: unknown } }>('shareCartUrl', 'mutation shareCartUrl { shareCart { fullUrl shortUrl } }', {}, 'shareCart')
  let d
  try {
    d = await withCart('shareCartUrl', share)
  } catch (e) {
    // one retry for a server hiccup, never for a GraphQL rejection
    if (!(e instanceof CartError && !notInitialized(e) && /^(5\d\d|timed out|network error)/.test(e.ref))) throw e
    d = await share()
  }
  const url = beatstarsUrl(d.shareCart?.fullUrl) ?? beatstarsUrl(d.shareCart?.shortUrl)
  if (!url) {
    console.warn('[koast cart] shareCart returned no usable beatstars url', d.shareCart)
    const got = String(d.shareCart?.fullUrl ?? d.shareCart?.shortUrl ?? 'empty').slice(0, 60)
    throw new CartError('no checkout url', `no checkout url · ${got}`)
  }
  return url
}

export function formatMoney(m: Money | null): string {
  if (!m) return ''
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: m.currency }).format(m.amount)
  } catch {
    return `$${m.amount.toFixed(2)}`
  }
}
