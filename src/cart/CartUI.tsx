import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import Artwork from '../beats/Artwork.tsx'
import { splitTitle } from '../beats/format.ts'
import { errorRef, fetchLicenses, formatMoney, licenseTitle, type CartItem, type License } from './api.ts'
import { useCart } from './CartContext.tsx'
import { trackAddToCart, trackBuyLink, trackCheckout } from '../analytics.ts'

/* Bottom sheet on phones, right-hand drawer on desktop: the same shell (and motion) as the filters. */
function Sheet({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode }) {
  const panelRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const close = useRef(onClose)
  close.current = onClose

  useEffect(() => {
    if (!open) return
    const prev = document.activeElement as HTMLElement | null
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    panelRef.current?.querySelector<HTMLElement>('[data-autofocus], button, a[href]')?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close.current()
      if (e.key === 'Tab' && panelRef.current) {
        const f = [...panelRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), a[href]')]
        if (!f.length) return
        const first = f[0]
        const last = f[f.length - 1]
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = overflow
      window.removeEventListener('keydown', onKey)
      prev?.focus()
    }
  }, [open])

  if (!open) return null
  return createPortal(
    <div className="fixed inset-0 z-[90]" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <div className="sheet-backdrop absolute inset-0 bg-ink/70" onClick={onClose} aria-hidden="true" />
      <div
        ref={panelRef}
        className="sheet absolute inset-x-0 bottom-0 flex max-h-[88dvh] flex-col rounded-t-[8px] border-t border-line bg-ink-3 lg:inset-y-0 lg:right-0 lg:left-auto lg:max-h-none lg:w-[440px] lg:rounded-none lg:border-t-0 lg:border-l"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className="gutter flex h-14 shrink-0 items-center justify-between gap-4 border-b border-line lg:h-16 lg:px-7">
          <h2 id={titleId} className="t-title min-w-0 truncate lowercase">
            {title}
          </h2>
          <button type="button" onClick={onClose} className="-mr-2 min-h-11 shrink-0 px-2 text-base text-bone lowercase">
            close
          </button>
        </div>
        <div className="gutter flex-1 overflow-y-auto overscroll-contain py-5 lg:px-7 lg:py-7">{children}</div>
        {footer && <div className="gutter shrink-0 border-t border-line py-4 lg:px-7">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}

/** What BeatStars said, small and readable in a phone screenshot. */
const Ref = ({ value }: { value: string }) => <p className="t-small mt-3 break-words text-dim">ref: {value}</p>

const priceText = (n: number | null) => (n == null ? '' : `$${n.toFixed(2)}`)

/* ---- license picker: that beat's real licenses, fetched live when it opens ---- */

type PickState = { status: 'loading' } | { status: 'ready'; itemId: string; licenses: License[] } | { status: 'failed'; ref: string }

export function LicensePicker() {
  const { picking: beat, closePicker, add, cart, openDrawer, storeUrl } = useCart()
  const [state, setState] = useState<PickState>({ status: 'loading' })
  const [busy, setBusy] = useState<string | null>(null)
  const [added, setAdded] = useState<string | null>(null)
  const [addErr, setAddErr] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!beat) return
    let alive = true
    setState({ status: 'loading' })
    setAddErr(null)
    setBusy(null)
    fetchLicenses(beat.id).then(
      (r) => alive && setState(r.licenses.length ? { status: 'ready', ...r } : { status: 'failed', ref: 'no licenses' }),
      (e) => alive && setState({ status: 'failed', ref: errorRef(e) }),
    )
    return () => {
      alive = false
    }
  }, [beat, attempt])

  if (!beat) return null
  const { name } = splitTitle(beat.title)
  const beatUrl = beat.url ?? storeUrl
  const inCart = (itemId: string, l: License) => l.inCart || cart.items.some((i) => i.itemId === itemId && i.contractId === l.id)

  const choose = async (itemId: string, l: License) => {
    setBusy(l.id)
    setAddErr(null)
    try {
      await add(itemId, l.id)
      trackAddToCart({ id: beat.id, name, license: l.title, price: l.price })
      // the button inverts to "added ✓" for a beat, then the cart opens
      setBusy(null)
      setAdded(l.id)
      await new Promise((r) => window.setTimeout(r, 750))
      setAdded(null)
      closePicker()
      openDrawer()
    } catch (e) {
      setAddErr(errorRef(e))
      setBusy(null)
    }
  }

  const fallback = (
    <a href={beatUrl} target="_blank" rel="noopener noreferrer" className="btn-solid mt-5 w-full" onClick={() => trackBuyLink({ id: beat.id, name })}>
      buy on beatstars ↗
    </a>
  )

  return (
    <Sheet
      open
      onClose={closePicker}
      title={<>choose a license</>}
      footer={
        <a href={beatUrl} target="_blank" rel="noopener noreferrer" className="link-quiet t-small text-mute">
          view this beat on beatstars ↗
        </a>
      }
    >
      <div className="mb-5 flex items-center gap-3">
        <Artwork src={beat.artwork} className="size-12 shrink-0" />
        <p className="min-w-0 truncate text-lg leading-tight font-bold text-bone" title={beat.title}>
          {name}
        </p>
      </div>

      {state.status === 'loading' && (
        <ul aria-busy="true" aria-label="loading licenses" className="border-t border-line">
          {[0, 1, 2].map((i) => (
            <li key={i} className="flex min-h-16 items-center justify-between border-b border-line">
              <span className="h-3 w-32 rounded-full bg-line" />
              <span className="h-3 w-14 rounded-full bg-line" />
            </li>
          ))}
        </ul>
      )}

      {state.status === 'failed' && (
        <div role="alert">
          <p className="text-bone lowercase">couldn't load the licenses right now.</p>
          <p className="t-small mt-1 text-mute lowercase">you can still buy it straight on beatstars.</p>
          {fallback}
          <button type="button" onClick={() => setAttempt((n) => n + 1)} className="btn-line mt-3 w-full">
            try again
          </button>
          <Ref value={state.ref} />
        </div>
      )}

      {state.status === 'ready' && (
        <>
          <ul className="border-t border-line" aria-label={`licenses for ${name}`}>
            {state.licenses.map((l) => {
              const there = inCart(state.itemId, l)
              const offer = l.offerOnly || (l.exclusive && l.price == null)
              return (
                <li key={l.id} className="grid min-h-16 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 border-b border-line py-3">
                  <div className="selectable min-w-0">
                    <p className="font-bold text-bone lowercase">{l.title}</p>
                    <p className="t-small text-mute tabular-nums">{offer ? 'make an offer' : priceText(l.price)}</p>
                  </div>
                  {added === l.id ? (
                    <button type="button" className="btn-solid min-w-24" data-added aria-label={`${l.title.toLowerCase()} added to cart`}>
                      added ✓
                    </button>
                  ) : offer ? (
                    <a href={beatUrl} target="_blank" rel="noopener noreferrer" className="btn-line" aria-label={`make an offer on ${l.title.toLowerCase()} for ${name}, on beatstars`}>
                      offer ↗
                    </a>
                  ) : there ? (
                    <button type="button" className="btn-line" onClick={() => (closePicker(), openDrawer())} aria-label={`${l.title.toLowerCase()} is in your cart, view cart`}>
                      in cart
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn-solid min-w-24"
                      disabled={busy !== null || added !== null}
                      onClick={() => choose(state.itemId, l)}
                      aria-label={`add ${l.title.toLowerCase()} for ${name}, ${priceText(l.price)}, to cart`}
                    >
                      {busy === l.id ? 'adding…' : 'add'}
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
          {addErr && (
            <div role="alert" className="mt-5">
              <p className="text-bone lowercase">couldn't add it to the cart.</p>
              <p className="t-small mt-1 text-mute lowercase">try again, or buy it straight on beatstars.</p>
              {fallback}
              <Ref value={addErr} />
            </div>
          )}
        </>
      )}
    </Sheet>
  )
}

/* ---- cart drawer ---- */

export function CartDrawer() {
  const { cart, drawerOpen, closeDrawer, remove, checkout, storeUrl } = useCart()
  const [removing, setRemoving] = useState<string | null>(null)
  const [err, setErr] = useState<{ kind: 'remove' | 'checkout'; ref: string } | null>(null)
  const [going, setGoing] = useState(false)

  useEffect(() => {
    if (!drawerOpen) {
      setErr(null)
      setGoing(false)
    }
  }, [drawerOpen])

  const n = cart.items.length
  const discount = cart.discount && cart.discount.amount > 0 ? cart.discount : null

  const onRemove = async (item: CartItem) => {
    setRemoving(item.itemId)
    setErr(null)
    try {
      await remove(item.itemId)
    } catch (e) {
      setErr({ kind: 'remove', ref: errorRef(e) })
    } finally {
      setRemoving(null)
    }
  }
  const onCheckout = async () => {
    setGoing(true)
    setErr(null)
    trackCheckout(cart.items.map((i) => ({ id: i.itemId, name: i.title, price: (i.salePrice ?? i.price)?.amount ?? null })))
    try {
      await checkout()
    } catch (e) {
      setErr({ kind: 'checkout', ref: errorRef(e) })
      setGoing(false)
    }
  }

  return (
    <Sheet
      open={drawerOpen}
      onClose={closeDrawer}
      title={
        <>
          cart{n > 0 && <span className="text-mute tabular-nums"> · {n === 1 ? '1 beat' : `${n} beats`}</span>}
        </>
      }
      footer={
        n > 0 ? (
          <div className="grid gap-3">
            {cart.message && <p className="t-small text-bone lowercase">{cart.message}</p>}
            {discount && (
              <p className="flex justify-between text-mute lowercase tabular-nums">
                <span>bulk discount</span>
                <span>−{formatMoney(discount)}</span>
              </p>
            )}
            {(
              [
                ['service fee', cart.serviceFee],
                ['tax', cart.tax],
              ] as const
            ).map(([label, m]) =>
              m && m.amount > 0 ? (
                <p key={label} className="flex justify-between text-mute lowercase tabular-nums">
                  <span>{label}</span>
                  <span>{formatMoney(m)}</span>
                </p>
              ) : null,
            )}
            <p className="flex justify-between text-lg font-bold text-bone lowercase tabular-nums">
              <span>total</span>
              <span>{formatMoney(cart.net)}</span>
            </p>
            <button type="button" onClick={onCheckout} disabled={going} className="btn-solid w-full" data-autofocus>
              {going ? 'opening checkout…' : 'checkout'}
            </button>
            {err?.kind === 'checkout' ? (
              <div role="alert">
                <p className="t-small text-bone lowercase">
                  couldn't open checkout. try again, or{' '}
                  <a href={storeUrl} target="_blank" rel="noopener noreferrer" className="link-quiet underline">
                    buy on beatstars ↗
                  </a>
                </p>
                <Ref value={err.ref} />
              </div>
            ) : (
              <p className="t-small text-dim lowercase">secure checkout on beatstars. coupon codes go in there.</p>
            )}
          </div>
        ) : undefined
      }
    >
      {n === 0 ? (
        <div className="py-6">
          <p className="text-bone lowercase">your cart is empty.</p>
          <p className="t-small mt-1 text-mute lowercase">pick a beat, choose a license, it lands here.</p>
          <button type="button" onClick={closeDrawer} className="btn-line mt-6">
            browse beats
          </button>
        </div>
      ) : (
        <>
          <ul className="border-t border-line" aria-label="cart items">
            {cart.items.map((item) => (
              <CartRow key={`${item.itemId}-${item.contractId}`} item={item} busy={removing === item.itemId} disabled={removing !== null} onRemove={() => onRemove(item)} />
            ))}
          </ul>
          {err?.kind === 'remove' && (
            <div role="alert" className="mt-4">
              <p className="t-small text-bone lowercase">couldn't remove it. try again.</p>
              <Ref value={err.ref} />
            </div>
          )}
        </>
      )}
    </Sheet>
  )
}

function CartRow({ item, busy, disabled, onRemove }: { item: CartItem; busy: boolean; disabled: boolean; onRemove: () => void }) {
  const { name } = splitTitle(item.title)
  const sale = item.salePrice && item.price && item.salePrice.amount < item.price.amount ? item.salePrice : null
  return (
    <li className="grid grid-cols-[48px_minmax(0,1fr)_auto] items-center gap-x-3 border-b border-line py-3">
      <Artwork src={item.artwork} className="size-12" />
      <div className="min-w-0">
        <p className="truncate font-bold text-bone" title={item.title}>
          {name}
        </p>
        <p className="t-small truncate text-mute lowercase">{licenseTitle(item.contractId)}</p>
        <button type="button" onClick={onRemove} disabled={disabled} className="t-small mt-1 min-h-8 text-dim lowercase underline-offset-4 hover:text-bone hover:underline disabled:opacity-40" aria-label={`remove ${name} from cart`}>
          {busy ? 'removing…' : 'remove'}
        </button>
      </div>
      <p className="text-right tabular-nums">
        {item.free || sale?.amount === 0 ? (
          <>
            <span className="t-small block text-dim line-through">{formatMoney(item.price)}</span>
            <span className="font-bold text-bone lowercase">free</span>
          </>
        ) : sale ? (
          <>
            <span className="t-small block text-dim line-through">{formatMoney(item.price)}</span>
            <span className="font-bold text-bone">{formatMoney(sale)}</span>
          </>
        ) : (
          <span className="font-bold text-bone">{formatMoney(item.price)}</span>
        )}
      </p>
    </li>
  )
}

/* ---- header button ---- */

export function CartButton({ className = '' }: { className?: string }) {
  const { cart, openDrawer } = useCart()
  const n = cart.items.length
  return (
    <button type="button" onClick={openDrawer} className={`icon-btn relative grid size-12 place-items-center text-bone ${className}`} aria-label={n ? `cart, ${n} ${n === 1 ? 'beat' : 'beats'}` : 'cart, empty'}>
      <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" className="block">
        <path d="M5 8h14l-1.2 11.2a1 1 0 0 1-1 .8H7.2a1 1 0 0 1-1-.8L5 8z M9 8V6.5a3 3 0 0 1 6 0V8" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
      </svg>
      {n > 0 && (
        <span key={n} aria-hidden="true" className="cart-count cart-pop absolute top-1.5 right-1 tabular-nums">
          {n}
        </span>
      )}
    </button>
  )
}
