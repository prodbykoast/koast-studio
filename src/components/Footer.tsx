import NavLinks from './NavLinks.tsx'
import { useContent } from '../content/ContentContext.tsx'

export default function Footer() {
  const SOCIALS = useContent().settings.footerSocials.filter((s) => s.show && s.href)
  return (
    <footer className="border-t border-line py-10 text-sm text-mute">
      <div className="mx-auto flex max-w-7xl flex-col gap-8 px-5 sm:px-8 md:flex-row md:items-end md:justify-between lg:px-12">
        <nav aria-label="footer">
          <NavLinks className="flex flex-wrap gap-x-5 gap-y-2" itemClassName="hover:text-paper transition-colors" />
        </nav>
        <ul className="flex flex-wrap gap-x-5 gap-y-2">
          {SOCIALS.map((s) => (
            <li key={s.label}>
              <a href={s.href} target="_blank" rel="noopener noreferrer" className="link-underline transition-colors hover:text-paper">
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
