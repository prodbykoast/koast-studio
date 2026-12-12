import { NavLink } from 'react-router-dom'
import { NAV } from '../links.ts'
import Logo from './Logo.tsx'
import SiteMenu from './SiteMenu.tsx'

export default function Header() {
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-ink/85 backdrop-blur-md" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
      <div className="gutter flex h-16 items-center justify-between gap-6">
        <Logo />
        <nav aria-label="primary" className="hidden md:block">
          <ul className="flex gap-7 text-[0.9375rem]">
            {NAV.map((item) => (
              <li key={item.to}>
                <NavLink to={item.to} end={item.to === "/"} className="link-quiet text-mute hover:text-bone aria-[current=page]:text-bone">
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <SiteMenu className="md:hidden" />
      </div>
    </header>
  )
}
