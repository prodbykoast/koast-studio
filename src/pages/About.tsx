import { Link } from 'react-router-dom'
import { useContent } from '../content/ContentContext.tsx'
import { usePageTitle } from '../usePageTitle.ts'

const PROOF = ['RIAA Gold', '120M+ streams', 'Netflix · HBO Max · NBA 2K']

export default function About() {
  usePageTitle('about')
  const { about } = useContent()
  const BIO = about.bio.filter((p) => p.trim())

  return (
    <div className="gutter page">
      <header className="page-head">
        <h1 data-reveal className="t-display">
          from coast to koast.
        </h1>
      </header>

      <div className="grid gap-12 md:grid-cols-12 md:gap-8">
        <figure data-reveal className="md:col-span-5">
          <span className="frame clean block aspect-[4/5]">
            <img src={about.photo.src} alt={about.photo.alt} width={1277} height={1920} className="h-full w-full object-cover" />
          </span>
        </figure>
        <div className="md:col-span-6 md:col-start-7 md:pt-2">
          {BIO.map((p, i) => (
            <p
              key={`${i}-${p.slice(0, 24)}`}
              data-reveal
              className={i === 0 ? 't-lead max-w-none text-bone' : 'mt-6 text-mute'}
              style={{ maxWidth: 'var(--measure)' }}
            >
              {p}
            </p>
          ))}

          <ul data-reveal aria-label="proof points" className="mt-12 grid border-y border-line sm:grid-cols-3">
            {PROOF.map((p, i) => (
              <li key={p} className={`t-small py-4 text-bone sm:px-4 ${i ? 'border-t border-line sm:border-t-0 sm:border-l' : 'sm:pl-0'}`}>
                {p}
              </li>
            ))}
          </ul>

          <div data-reveal className="mt-12">
            <Link to="/contact" className="link-quiet t-headline">
              let's work. →
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}
