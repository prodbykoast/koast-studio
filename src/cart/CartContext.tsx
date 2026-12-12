import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import type { Beat } from '../beats/feed.ts'
import { addItem, cartUsed, checkoutUrl, EMPTY_CART, getCart, removeItem, type Cart } from './api.ts'
import { CartDrawer, LicensePicker } from './CartUI.tsx'

type Ctx = {
  cart: Cart
  /** the beat whose license picker is open */
  picking: Beat | null
  pick: (beat: Beat) => void
  closePicker: () => void
  drawerOpen: boolean
  openDrawer: () => void
  closeDrawer: () => void
  add: (itemId: string, contractId: string) => Promise<void>
  remove: (itemId: string) => Promise<void>
  checkout: () => Promise<void>
  /** fall back to this when a cart call fails */
  storeUrl: string
  setStoreUrl: (url: string) => void
}

const CartContext = createContext<Ctx | null>(null)

export function useCart() {
  const c = useContext(CartContext)
  if (!c) throw new Error('useCart outside CartProvider')
  return c
}
/** For components that may render without the provider (keeps them working if the cart is absent). */
export function useOptionalCart() {
  return useContext(CartContext)
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [cart, setCart] = useState<Cart>(EMPTY_CART)
  const [picking, setPicking] = useState<Beat | null>(null)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [storeUrl, setStoreUrl] = useState('https://www.beatstars.com/koast')
  const { pathname } = useLocation()

  // Sync the item count once, on /beats, and only for browsers that have used the cart before:
  // a visitor who never adds anything never talks to BeatStars. A failure just leaves the count at 0.
  const [synced, setSynced] = useState(false)
  useEffect(() => {
    if (synced || !pathname.startsWith('/beats') || !cartUsed()) return
    setSynced(true)
    getCart().then(setCart, () => {})
  }, [pathname, synced])

  const add = useCallback(async (itemId: string, contractId: string) => {
    setCart(await addItem(itemId, contractId))
  }, [])
  const remove = useCallback(async (itemId: string) => {
    setCart(await removeItem(itemId))
  }, [])
  const checkout = useCallback(async () => {
    // same tab: never caught by a popup blocker (an await before window.open is, on iOS Safari)
    window.location.assign(await checkoutUrl())
  }, [])

  const value = useMemo<Ctx>(
    () => ({
      cart,
      picking,
      pick: (b) => setPicking(b),
      closePicker: () => setPicking(null),
      drawerOpen,
      openDrawer: () => {
        setDrawerOpen(true)
        // refresh when opened: the cart is BeatStars' state, it can change in another tab
        if (cartUsed()) getCart().then(setCart, () => {})
      },
      closeDrawer: () => setDrawerOpen(false),
      add,
      remove,
      checkout,
      storeUrl,
      setStoreUrl,
    }),
    [cart, picking, drawerOpen, add, remove, checkout, storeUrl],
  )

  return (
    <CartContext.Provider value={value}>
      {children}
      <LicensePicker />
      <CartDrawer />
    </CartContext.Provider>
  )
}
