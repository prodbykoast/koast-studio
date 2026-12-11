import { NavLink } from 'react-router-dom'
import { NAV } from '../links.ts'
import { useContent } from '../content/ContentContext.tsx'

export default function Footer() {
  const SOCIALS = useContent().settings.footerSocials.filter((s) => s.show && s.href)
  return (
    <footer className="gutter border-t border-line py-10 text-[15px] text-dim">
      <div className="flex flex-col gap-8 md:flex-row md:items-end md:justify-between">
        <nav aria-label="footer">
          <ul className="flex flex-wrap gap-x-5 gap-y-2">
            {NAV.map((item) => (
              <li key={item.to}>
                <NavLink to={item.to} end className="link-quiet text-mute hover:text-bone">
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <ul className="flex flex-wrap gap-x-5 gap-y-2">
          {SOCIALS.map((s) => (
            <li key={s.label}>
              <a href={s.href} target="_blank" rel="noopener noreferrer" className="link-quiet text-mute hover:text-bone">
                {s.label}
              </a>
            </li>
          ))}
        </ul>
        <p className="lowercase">© {new Date().getFullYear()} koast.studio</p>
      </div>
    </footer>
  )
}
