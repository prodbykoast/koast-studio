// admin navigation pieces shared by the shell, the overview and the sales screen.
import type { SectionKey } from '../content/defaults.ts'

export type Tab = SectionKey | 'overview' | 'messages' | 'sales'
/** What each section is for, in one plain line, and the public page it edits (if any). */
export const ABOUT_TAB: Record<Tab, { blurb: string; page?: string }> = {
  overview: { blurb: 'what needs you, and a way into everything else.' },
  home: { blurb: 'the first screen: background video, its still image and the enter button.', page: '/' },
  beats: { blurb: 'the beat store: beatstars link, bulk deals line, license cards and loop fixes.', page: '/beats' },
  sounds: { blurb: 'your kits (each gets its own page) and the songs that use them.', page: '/sounds' },
  music: { blurb: 'your releases (cover, link, loop video) and the apple music playlist.', page: '/music' },
  about: { blurb: 'bio, photo, stats, sync logos and the artists you’ve worked with.', page: '/about' },
  contact: { blurb: 'where the contact form sends to, and your social links.', page: '/contact' },
  messages: { blurb: 'what people sent through the contact form. newest first.' },
  sales: { blurb: 'sell beats direct: make a sale, get paid, deliver files and licenses.' },
  settings: { blurb: 'site-wide: favicon, footer socials and tracking tags.' },
}
/** Where you are: "overview / site pages / home". Every step but the last is a link back. */
export function Crumbs({ trail }: { trail: { label: string; href?: string; onClick?: () => void }[] }) {
  return (
    <nav aria-label="you are here" className="admin-crumbs">
      <ol>
        {trail.map((c, i) => (
          <li key={i}>
            {i === trail.length - 1 ? (
              <span aria-current="page">{c.label}</span>
            ) : c.href ? (
              <a href={c.href} onClick={c.onClick && ((e) => (e.preventDefault(), c.onClick!()))}>
                {c.label}
              </a>
            ) : (
              <span>{c.label}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  )
}

