import { Link } from 'react-router-dom'
import { useContent } from '../content/ContentContext.tsx'
import { DEFAULTS } from '../content/defaults.ts'
import { usePageTitle } from '../usePageTitle.ts'

// Proof, biggest number first. Each label reads on its own.
const STATS = [
  { big: '120M+', label: 'streams across all platforms' },
  { big: 'Gold', label: 'RIAA certified' },
]
// Real platform marks as vectors, recoloured to bone (#efe7d6) so they sit with the stats:
// Netflix wordmark: SVG Logos (Gil Barbara, CC0). HBO Max: Streamline Logos (CC BY 4.0).
// NBA 2K: the NBA logoman + the 2K letters, both from Simple Icons (CC0), set side by side.
// `h` scales each mark so the three read at the same optical size.
const SYNC = [
  { src: '/assets/sync/netflix.svg', alt: 'Netflix', w: 512, h: 138, scale: 1 },
  { src: '/assets/sync/hbo-max.svg', alt: 'HBO Max', w: 2249, h: 1676, scale: 1.45 },
  { src: '/assets/sync/nba-2k.svg', alt: 'NBA 2K', w: 3668, h: 2400, scale: 1.5 },
]

// Names as the bio lists them, plus Shordie Shordie from the site's own releases (music page).
// Yhung T.O. is left out on purpose: he's in SOB x RBE, already listed.
const EXTRA_CREDITS = ['Shordie Shordie']
// Koast's Genius songs page, supplied by Cory.
const GENIUS_CREDITS_URL = 'https://genius.com/artists/Koast/songs'

function namesIn(bio: string[]) {
  const m = bio.join(' ').match(/artists including (.+?), and more/i)
  return m ? m[1].split(/,\s*/).filter(Boolean) : []
}
function workedWith(bio: string[]) {
  // the names are read from the bio sentence; if an edited bio drops that wording, keep the
  // built-in list instead of silently shrinking to the extras
  const found = namesIn(bio)
  const names = found.length ? found : namesIn(DEFAULTS.about.bio)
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
                <img key={l.alt} src={l.src} alt={l.alt} width={l.w} height={l.h} loading="lazy" style={{ ['--logo-scale' as string]: l.scale }} />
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
