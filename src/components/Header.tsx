import { NavLink, useLocation } from 'react-router-dom'
import { useCart } from '../cart/CartContext.tsx'
import { CartButton } from '../cart/CartUI.tsx'
import { NAV } from '../links.ts'
import Logo from './Logo.tsx'
import SiteMenu from './SiteMenu.tsx'

export default function Header() {
  const { pathname } = useLocation()
  const { cart } = useCart()
  // the cart lives with the beats: shown on /beats, and anywhere once something is in it
  const showCart = pathname.startsWith('/beats') || cart.items.length > 0
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-ink/85 backdrop-blur-md" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
      <div className="gutter flex h-16 items-center justify-between gap-6">
        <Logo />
        <nav aria-label="primary" className="hidden md:block">
          <ul className="fade-group flex gap-7 text-[0.9375rem]">
            {NAV.map((item) => (
              <li key={item.to}>
                <NavLink to={item.to} end={item.to === "/"} className="link-quiet text-mute hover:text-bone aria-[current=page]:text-bone">
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="-mr-3 flex items-center">
          {showCart && <CartButton />}
          <SiteMenu className="md:hidden" toggleClassName="mr-0.5" />
        </div>
      </div>
    </header>
  )
}
