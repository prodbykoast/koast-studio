import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import type { Beat } from '../beats/feed.ts'
import { addItem, cartUsed, checkoutUrl, EMPTY_CART, ensureCart, getCart, removeItem, type Cart } from './api.ts'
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

  // Initialise the BeatStars guest cart (a cart read, same Uuid) once per page load: on /beats, and on
  // any page for a browser that has used the cart. Adds wait for it (ensureCart in api.ts), which
  // stops the first-add "Cart has yet to be initialized." failure. Also syncs the item count.
  const [synced, setSynced] = useState(false)
  useEffect(() => {
    if (synced || !(pathname.startsWith('/beats') || cartUsed())) return
    setSynced(true)
    ensureCart().then((c) => c && setCart(c))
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
      pick: (b) => {
        setPicking(b)
        void ensureCart() // warm: the cart is set up while the licenses load, before any add
      },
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
