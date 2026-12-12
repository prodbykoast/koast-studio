import { Link } from 'react-router-dom'
import { useContent } from '../content/ContentContext.tsx'
import { DEFAULTS } from '../content/defaults.ts'
import { usePageTitle } from '../usePageTitle.ts'

// Real platform marks as vectors, recoloured to bone (#efe7d6) so they sit with the stats:
// Netflix wordmark: SVG Logos (Gil Barbara, CC0). HBO Max: Streamline Logos (CC BY 4.0).
// NBA 2K: the NBA logoman + the 2K letters, both from Simple Icons (CC0), set side by side.
// `scale` sizes each mark so the three read at the same optical size. /admin toggles each on or off.
const SYNC = [
  { key: 'netflix', src: '/assets/sync/netflix.svg', alt: 'Netflix', w: 512, h: 138, scale: 1 },
  { key: 'hbomax', src: '/assets/sync/hbo-max.svg', alt: 'HBO Max', w: 2249, h: 1676, scale: 1.45 },
  { key: 'nba2k', src: '/assets/sync/nba-2k.svg', alt: 'NBA 2K', w: 3668, h: 2400, scale: 1.5 },
] as const

function namesIn(bio: string[]) {
  const m = bio.join(' ').match(/artists including (.+?), and more/i)
  return m ? m[1].split(/,\s*/).filter(Boolean) : []
}
function workedWith(bio: string[], extra: string[]) {
  // the names are read from the bio sentence; if an edited bio drops that wording, keep the
  // built-in list instead of silently shrinking to the extras
  const found = namesIn(bio)
  const names = found.length ? found : namesIn(DEFAULTS.about.bio)
  const more = extra.map((n) => n.trim()).filter(Boolean)
  return [...names, ...more.filter((n, i) => !names.includes(n) && more.indexOf(n) === i)]
}

export default function About() {
  usePageTitle('about')
  const { about } = useContent()
  const BIO = about.bio.filter((p) => p.trim())
  const artists = workedWith(BIO, about.extraCredits)
  const stats = about.stats.filter((p) => p.big.trim())
  const sync = SYNC.filter((l) => about.sync[l.key])
  const genius = /^https?:\/\//i.test(about.geniusUrl.trim()) ? about.geniusUrl.trim() : ''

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

      {(stats.length > 0 || sync.length > 0) && (
        <section aria-label="proof points" className="section">
          <ul data-reveal className="grid border-t border-line md:grid-cols-3">
            {stats.map((p, i) => (
              <li key={`${i}-${p.big}`} className={`proof ${i ? 'md:border-l md:pl-8' : ''}`}>
                <span className="stat">{p.big}</span>
                {p.label.trim() && <span className="t-label proof-label">{p.label}</span>}
              </li>
            ))}
            {sync.length > 0 && (
              <li className={`proof ${stats.length ? 'md:border-l md:pl-8' : ''}`}>
                <span className="sync-logos">
                  {sync.map((l) => (
                    <img key={l.key} src={l.src} alt={l.alt} width={l.w} height={l.h} loading="lazy" style={{ ['--logo-scale' as string]: l.scale }} />
                  ))}
                </span>
                <span className="t-label proof-label">sync featured on</span>
              </li>
            )}
          </ul>
        </section>
      )}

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
              {genius ? (
                <a href={genius} target="_blank" rel="noopener noreferrer" className="more-link">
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
