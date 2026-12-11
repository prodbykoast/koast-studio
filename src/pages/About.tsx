import { Link } from 'react-router-dom'
import { useContent } from '../content/ContentContext.tsx'
import { usePageTitle } from '../usePageTitle.ts'

// Proof, biggest number first. Each label reads on its own.
const STATS = [
  { big: '120M+', label: 'streams across all platforms' },
  { big: 'Gold', label: 'RIAA certified' },
]
// Real platform marks, cut from the site's own about-photo-4 (white on transparent).
const SYNC = [
  { src: '/assets/sync/netflix.png', alt: 'Netflix', w: 517, h: 141 },
  { src: '/assets/sync/hbo-max.png', alt: 'HBO Max', w: 666, h: 118 },
  { src: '/assets/sync/nba-2k.png', alt: 'NBA 2K', w: 607, h: 120 },
]

// Names as the bio lists them, plus artists from the site's own releases (music page).
const EXTRA_CREDITS = ['Shordie Shordie', 'Yhung T.O.']
// Koast's Genius credits page. Left empty until the URL is confirmed as his:
// with no URL, "+ many more" renders as quiet text instead of a guessed link.
const GENIUS_CREDITS_URL = ''

function workedWith(bio: string[]) {
  const m = bio.join(' ').match(/artists including (.+?), and more/i)
  const names = m ? m[1].split(/,\s*/).filter(Boolean) : []
  return [...names, ...EXTRA_CREDITS.filter((n) => !names.includes(n))]
}

export default function About() {
  usePageTitle('about')
  const { about } = useContent()
  const BIO = about.bio.filter((p) => p.trim())
  const artists = workedWith(BIO)

  return (
    <div className="gutter page">
      <header className="page-head">
        <h1 data-reveal className="t-display">
          from coast to koast.
        </h1>
      </header>

      <div className="grid gap-10 md:grid-cols-12 md:gap-8">
        <figure data-reveal className="md:col-span-5">
          <span className="frame clean block aspect-[4/5]">
            <img src={about.photo.src} alt={about.photo.alt} width={1277} height={1920} className="h-full w-full object-cover" />
          </span>
        </figure>
        <div className="md:col-span-6 md:col-start-7 md:self-end">
          {BIO.map((p, i) => (
            <p
              key={`${i}-${p.slice(0, 24)}`}
              data-reveal
              className={i === 0 ? 'about-lead text-bone' : 'mt-6 text-mute'}
              style={{ maxWidth: 'var(--measure)' }}
            >
              {p}
            </p>
          ))}
        </div>
      </div>

      <section aria-label="proof points" className="section">
        <ul data-reveal className="grid border-t border-line md:grid-cols-3">
          {STATS.map((p, i) => (
            <li key={p.label} className={`proof ${i ? 'md:border-l md:pl-8' : ''}`}>
              <span className="stat">{p.big}</span>
              <span className="t-label proof-label">{p.label}</span>
            </li>
          ))}
          <li className="proof md:border-l md:pl-8">
            <span className="sync-logos">
              {SYNC.map((l) => (
                <img key={l.alt} src={l.src} alt={l.alt} width={l.w} height={l.h} loading="lazy" />
              ))}
            </span>
            <span className="t-label proof-label">sync featured on</span>
          </li>
        </ul>
      </section>

      {artists.length > 0 && (
        <section aria-labelledby="worked-with" className="section">
          <h2 id="worked-with" className="t-label">
            worked with
          </h2>
          <ul data-reveal className="worked-with mt-5">
            {artists.map((a) => (
              <li key={a}>{a}</li>
            ))}
            <li className="more-credits">
              {GENIUS_CREDITS_URL ? (
                <a href={GENIUS_CREDITS_URL} target="_blank" rel="noopener noreferrer" className="more-link">
                  + many more<span aria-hidden="true" className="more-arrow">↗</span>
                  <span className="sr-only"> (Koast's credits on Genius, opens in a new tab)</span>
                </a>
              ) : (
                <span>+ many more</span>
              )}
            </li>
          </ul>
        </section>
      )}

      <section aria-label="get in touch" className="section">
        <Link to="/contact" data-reveal className="cta-row group">
          <span>let's work.</span>
          <span aria-hidden="true" className="cta-arrow">
            →
          </span>
        </Link>
      </section>
    </div>
  )
}
