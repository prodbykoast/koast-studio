import { Link, NavLink } from 'react-router-dom'
import { NAV } from '../links.ts'
import { useContent } from '../content/ContentContext.tsx'

export default function Footer() {
  const { settings } = useContent()
  const SOCIALS = settings.footerSocials.filter((s) => s.show && s.href)

  return (
    <footer
      className="gutter border-t border-line pt-14 text-mute"
      style={{ paddingBottom: 'calc(2.5rem + var(--player-h) + env(safe-area-inset-bottom))' }}
    >
      <div className="grid grid-cols-2 gap-x-6 gap-y-10 md:grid-cols-12">
        <nav aria-label="footer" className="md:col-span-2 md:col-start-8">
          <p className="t-label">pages</p>
          <ul className="fade-group mt-4 space-y-2">
            {NAV.map((item) => (
              <li key={item.to}>
                <NavLink to={item.to} end className="link-quiet text-mute">
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="md:col-span-2 md:col-start-11">
          <p className="t-label">follow</p>
          <ul className="fade-group mt-4 space-y-2">
            {SOCIALS.map((s) => (
              <li key={s.label}>
                <a href={s.href} target="_blank" rel="noopener noreferrer" className="link-quiet text-mute">
                  {s.label}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="t-small mt-14 flex flex-wrap justify-between gap-x-6 gap-y-2 border-t border-line pt-6 text-dim lowercase">
        <p>© {new Date().getFullYear()} koast.studio</p>
        <Link to="/privacy" className="link-quiet text-dim">
          privacy
        </Link>
      </div>
    </footer>
  )
}
