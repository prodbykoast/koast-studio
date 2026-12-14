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
      return true
    } catch (e) {
      setErr({ kind: 'remove', ref: errorRef(e) })
      return false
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

/* ---- swipe to remove ----
   Pointer events + touch-action: pan-y. The browser owns vertical scrolling (and cancels the pointer when it
   takes it), so a vertical scroll never drags a row sideways; once we lock horizontal, the row only moves on X. */

const ACTION_W = 88 // revealed "remove" width
const LOCK = 8 // px of travel before deciding the axis

/** Critically-damped-ish spring on one number. Interruptible: a new target keeps the current velocity. */
function useSpring(apply: (x: number) => void) {
  const s = useRef({ x: 0, v: 0, to: 0, raf: 0, done: undefined as undefined | (() => void) })
  const stop = () => {
    cancelAnimationFrame(s.current.raf)
    s.current.raf = 0
  }
  const set = (x: number) => {
    stop()
    s.current.x = x
    s.current.v = 0
    apply(x)
  }
  const to = (target: number, velocity = s.current.v, done?: () => void) => {
    stop()
    const st = s.current
    st.to = target
    st.v = velocity
    st.done = done
    let last = performance.now()
    const k = 420
    const c = 40 // ~critical for k=420 (2*sqrt(k) ≈ 41): no wobble, no lag
    const tick = (now: number) => {
      const dt = Math.min(0.032, (now - last) / 1000)
      last = now
      const a = -k * (st.x - st.to) - c * st.v
      st.v += a * dt
      st.x += st.v * dt
      if (Math.abs(st.x - st.to) < 0.4 && Math.abs(st.v) < 8) {
        st.x = st.to
        st.v = 0
        st.raf = 0
        apply(st.x)
        st.done?.()
        return
      }
      apply(st.x)
      st.raf = requestAnimationFrame(tick)
    }
    st.raf = requestAnimationFrame(tick)
  }
  useEffect(() => stop, [])
  return { set, to, get: () => s.current.x, setV: (v: number) => (s.current.v = v) }
}

function CartRow({ item, busy, disabled, onRemove }: { item: CartItem; busy: boolean; disabled: boolean; onRemove: () => Promise<boolean> }) {
  const { name } = splitTitle(item.title)
  const sale = item.salePrice && item.price && item.salePrice.amount < item.price.amount ? item.salePrice : null
  const liRef = useRef<HTMLLIElement>(null)
  const fgRef = useRef<HTMLDivElement>(null)
  const bgRef = useRef<HTMLDivElement>(null)
  const labelRef = useRef<HTMLSpanElement>(null)
  const [gone, setGone] = useState(false)

  const paint = (x: number) => {
    if (fgRef.current) fgRef.current.style.transform = x ? `translate3d(${x}px,0,0)` : ''
    if (bgRef.current) bgRef.current.style.visibility = x < -0.5 ? 'visible' : 'hidden'
    // the label rides the row's edge once the swipe goes past the reveal width
    if (labelRef.current) labelRef.current.style.transform = `translate3d(${Math.min(0, x + ACTION_W)}px,0,0)`
  }
  const spring = useSpring(paint)
  const g = useRef({ id: -1, x0: 0, y0: 0, start: 0, axis: '' as '' | 'x' | 'y', moved: false, samples: [] as { t: number; x: number }[] })

  const width = () => fgRef.current?.offsetWidth ?? 360
  const reduce = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

  const collapse = (open: boolean) => {
    const li = liRef.current
    if (!li) return
    if (!open) {
      li.style.height = `${li.offsetHeight}px`
      void li.offsetHeight
      li.style.transition = reduce() ? 'none' : 'height 240ms cubic-bezier(0.22,1,0.36,1)'
      li.style.height = '0px'
    } else {
      const h = li.scrollHeight
      li.style.transition = reduce() ? 'none' : 'height 240ms cubic-bezier(0.22,1,0.36,1)'
      li.style.height = `${h}px`
      const clear = () => {
        li.style.height = ''
        li.style.transition = ''
      }
      if (reduce()) clear()
      else li.addEventListener('transitionend', clear, { once: true })
    }
  }

  const commit = (velocity = 0) => {
    setGone(true)
    const done = async () => {
      collapse(false)
      const ok = await onRemove()
      if (!ok) {
        // BeatStars said no: bring the row back exactly where it was
        setGone(false)
        collapse(true)
        spring.to(0, 0)
      }
    }
    if (reduce()) {
      spring.set(-width())
      done()
    } else spring.to(-width() - 24, Math.min(velocity, -1400), done)
  }

  const onPointerDown = (e: React.PointerEvent) => {
    if (disabled || gone || (e.pointerType === 'mouse' && e.button !== 0)) return
    const s = g.current
    s.id = e.pointerId
    s.x0 = e.clientX - spring.get()
    s.y0 = e.clientY
    s.start = spring.get()
    s.axis = ''
    s.moved = false
    s.samples = [{ t: e.timeStamp, x: e.clientX }]
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const s = g.current
    if (e.pointerId !== s.id) return
    const dx = e.clientX - s.x0 - s.start
    const dy = e.clientY - s.y0
    if (!s.axis) {
      if (Math.abs(dx) < LOCK && Math.abs(dy) < LOCK) return
      s.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
      if (s.axis === 'y') return
      s.x0 = e.clientX - s.start // no jump: start tracking from here
      fgRef.current?.setPointerCapture(e.pointerId)
      spring.set(s.start)
    }
    if (s.axis !== 'x') return
    s.moved = true
    let x = e.clientX - s.x0
    const w = width()
    if (x > 0) x = x * 0.25 // rubber band to the right: nothing lives there
    else if (x < -w) x = -w + (x + w) * 0.25
    spring.set(x)
    s.samples.push({ t: e.timeStamp, x: e.clientX })
    if (s.samples.length > 6) s.samples.shift()
  }
  const end = (e: React.PointerEvent, cancelled: boolean) => {
    const s = g.current
    if (e.pointerId !== s.id) return
    s.id = -1
    if (s.axis !== 'x') return
    const a = s.samples[0]
    const b = s.samples[s.samples.length - 1]
    const v = b.t > a.t ? ((b.x - a.x) / (b.t - a.t)) * 1000 : 0 // px/s
    spring.setV(v)
    const x = spring.get()
    const w = width()
    if (!cancelled && (x < -w * 0.55 || (x < -ACTION_W && v < -1100))) commit(v)
    else if (!cancelled && (x < -ACTION_W / 2 || v < -500) && v < 300) spring.to(-ACTION_W, v)
    else spring.to(0, v)
  }
  // a drag is not a tap; a tap on an open row closes it instead of hitting what's under the finger
  const onClickCapture = (e: React.MouseEvent) => {
    if (g.current.moved) {
      g.current.moved = false
      e.preventDefault()
      e.stopPropagation()
    } else if (spring.get() < -1) {
      e.preventDefault()
      e.stopPropagation()
      spring.to(0)
    }
  }

  useEffect(() => {
    if (disabled && !gone && spring.get() !== 0) spring.to(0)
  }, [disabled]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <li ref={liRef} className="relative overflow-hidden" aria-hidden={gone || undefined}>
      <div ref={bgRef} className="absolute inset-0 flex justify-end bg-bone" style={{ visibility: 'hidden' }}>
        <button
          type="button"
          tabIndex={-1}
          aria-hidden="true"
          onClick={() => commit()}
          className="flex h-full w-[88px] items-center justify-center text-sm font-bold text-ink lowercase"
        >
          <span ref={labelRef} className="block">
            remove
          </span>
        </button>
      </div>
      <div
        ref={fgRef}
        className="relative grid grid-cols-[48px_minmax(0,1fr)_auto] items-center gap-x-3 border-b border-line bg-ink-3 py-3 select-none"
        style={{ touchAction: 'pan-y' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => end(e, false)}
        onPointerCancel={(e) => end(e, true)}
        onClickCapture={onClickCapture}
      >
        <Artwork src={item.artwork} className="size-12" />
        <div className="min-w-0">
          <p className="truncate font-bold text-bone" title={item.title}>
            {name}
          </p>
          <p className="t-small truncate text-mute lowercase">{licenseTitle(item.contractId)}</p>
          <button type="button" onClick={() => onRemove()} disabled={disabled} className="t-small mt-1 min-h-8 text-dim lowercase underline-offset-4 hover:text-bone hover:underline disabled:opacity-40" aria-label={`remove ${name} from cart`}>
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
      </div>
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
