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
export type Cart = { quantity: number; items: CartItem[]; gross: Money | null; discount: Money | null; net: Money | null; message: string }

export const EMPTY_CART: Cart = { quantity: 0, items: [], gross: null, discount: null, net: null, message: '' }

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

export class CartError extends Error {}

async function gql<T>(operationName: string, query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', App: APP, Version: VERSION, Uuid: guestId(), 'bst-session-id': tabId() },
      body: JSON.stringify({ operationName, variables, query }),
    })
    if (!res.ok) throw new CartError(`beatstars ${res.status}`)
    const data = (await res.json()) as { data?: T; errors?: { message?: string }[] }
    if (data.errors?.length || !data.data) throw new CartError(data.errors?.[0]?.message ?? 'no data')
    return data.data
  } catch (e) {
    throw e instanceof CartError ? e : new CartError(ctrl.signal.aborted ? 'timed out' : 'network error')
  } finally {
    clearTimeout(timer)
  }
}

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
  const d = await gql<{ track?: { id?: string; attachedContracts?: { content?: RawContract[] } } }>('GetLicensesFromTrack', LICENSES, { id: trackId })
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
const CART = `quantity gross ${MONEY} discount ${MONEY} net ${MONEY}
  event { message bulkDiscountRecommendation { message } }
  groups { items { itemId contractId free price ${MONEY} salePrice ${MONEY} details { title artwork { sizes { small } } } } }`

type RawMoney = { amount?: unknown; currency?: unknown } | null | undefined
type RawCart = {
  quantity?: unknown
  gross?: RawMoney
  discount?: RawMoney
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
  return { quantity: Number.isFinite(q) ? q : items.length, items, gross: money(raw.gross), discount: money(raw.discount), net: money(raw.net), message }
}

export async function getCart(): Promise<Cart> {
  const d = await gql<{ cart: RawCart }>('getCartMini', `query getCartMini { cart { ${CART} } }`)
  return toCart(d.cart)
}

export async function addItem(itemId: string, contractId: string): Promise<Cart> {
  markUsed()
  const d = await gql<{ addItem: RawCart }>(
    'addItemToCartV3',
    `mutation addItemToCartV3($contractId: String, $itemId: String!, $recommId: String) { addItem(contractId: $contractId, itemId: $itemId, recommId: $recommId) { ${CART} } }`,
    { itemId, contractId },
  )
  return toCart(d.addItem)
}

export async function removeItem(itemId: string): Promise<Cart> {
  const d = await gql<{ removeItem: RawCart }>('removeItemFromCartV3', `mutation removeItemFromCartV3($itemId: String!) { removeItem(itemId: $itemId) { ${CART} } }`, { itemId })
  return toCart(d.removeItem)
}

/** BeatStars checkout URL for this guest cart. */
export async function checkoutUrl(): Promise<string> {
  const d = await gql<{ shareCart?: { fullUrl?: unknown; shortUrl?: unknown } }>('shareCartUrl', 'mutation shareCartUrl { shareCart { fullUrl shortUrl } }')
  const url = String(d.shareCart?.fullUrl ?? d.shareCart?.shortUrl ?? '')
  // only ever send the visitor to BeatStars (beatstars.com or its bsta.rs short links)
  if (!/^https:\/\/([a-z0-9-]+\.)*(beatstars\.com|bsta\.rs)(\/|$)/i.test(url)) throw new CartError('no checkout url')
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
