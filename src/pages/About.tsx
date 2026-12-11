import { Link } from 'react-router-dom'
import { useContent } from '../content/ContentContext.tsx'
import { usePageTitle } from '../usePageTitle.ts'

// Credentials (verbatim): RIAA Gold / 120M+ streams / Netflix · HBO Max · NBA 2K, set as type.
const PROOF = [
  { big: 'gold', label: 'RIAA Gold' },
  { big: '120m+', label: '120M+ streams' },
  { big: 'Netflix · HBO Max · NBA 2K', label: 'featured on', small: true },
]

// Names exactly as the bio lists them ("Roddy Ricch, E-40, YG, ..."): pulled from the bio itself.
function workedWith(bio: string[]) {
  const m = bio.join(' ').match(/artists including (.+?), and more/i)
  return m ? m[1].split(/,\s*/).filter(Boolean) : []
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
          {PROOF.map((p, i) => (
            <li key={p.label} className={`flex items-baseline justify-between gap-6 border-b border-line py-5 md:flex-col md:items-start md:justify-start md:border-b-0 md:py-8 ${i ? 'md:border-l md:pl-8' : ''}`}>
              <span aria-hidden={!p.small} className={p.small ? 'stat stat--sm lowercase' : 'stat'}>
                {p.big}
              </span>
              <span className="t-label shrink-0 text-right md:mt-4 md:text-left">{p.label}</span>
            </li>
          ))}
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
