import { NavLink, useLocation } from 'react-router-dom'
import { NAV } from '../links.ts'
import { CONTACT_EMAIL } from '../content/defaults.ts'
import { useContent } from '../content/ContentContext.tsx'

export default function Footer() {
  const { settings, about } = useContent()
  const { pathname } = useLocation()
  const SOCIALS = settings.footerSocials.filter((s) => s.show && s.href)
  // photo credit lives here, not as a caption under the photo (one footer line)
  const credit = pathname === '/about' && about.photo.caption ? about.photo.caption : null

  return (
    <footer
      className="gutter border-t border-line pt-14 text-mute"
      style={{ paddingBottom: 'calc(2.5rem + var(--player-h) + env(safe-area-inset-bottom))' }}
    >
      <div className="grid grid-cols-2 gap-x-6 gap-y-10 md:grid-cols-12">
        <div className="col-span-2 md:col-span-5">
          <img src="/assets/koast.studio-logo.png" alt="koast.studio" width={1056} height={332} loading="lazy" className="h-8 w-auto" />
          <p className="t-small mt-4 text-dim lowercase">producer · songwriter · engineer. los angeles.</p>
          <a href={`mailto:${CONTACT_EMAIL}`} className="link-quiet mt-3 inline-block">
            {CONTACT_EMAIL}
          </a>
        </div>
        <nav aria-label="footer" className="md:col-span-2 md:col-start-8">
          <p className="t-label">pages</p>
          <ul className="mt-4 space-y-2">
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
          <ul className="mt-4 space-y-2">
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
        {credit && <p>{credit}</p>}
      </div>
    </footer>
  )
}
