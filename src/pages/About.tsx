import { Link } from 'react-router-dom'
import { useContent } from '../content/ContentContext.tsx'
import { usePageTitle } from '../usePageTitle.ts'

const PROOF = ['RIAA Gold', '120M+ streams', 'Netflix · HBO Max · NBA 2K']

export default function About() {
  usePageTitle('about')
  const { about } = useContent()
  const BIO = about.bio.filter((p) => p.trim())

  return (
    <div className="gutter pb-24 sm:pb-32">
      <header className="pt-16 pb-12 sm:pt-24 sm:pb-16">
        <h1 data-reveal className="t-display">
          from coast to koast.
        </h1>
      </header>

      <div className="grid gap-10 md:grid-cols-12 md:gap-12">
        <figure data-reveal className="md:col-span-5">
          <img
            src={about.photo.src}
            alt={about.photo.alt}
            width={1277}
            height={1920}
            className="clean aspect-[4/5] w-full rounded-[8px] border border-line bg-ink-3 object-cover"
          />
          {about.photo.caption && <figcaption className="mt-3 text-[13px] text-dim lowercase">{about.photo.caption}</figcaption>}
        </figure>
        <div className="space-y-6 leading-relaxed text-bone md:col-span-6 md:col-start-7 md:self-end md:text-[17px]">
          {BIO.map((p, i) => (
            <p key={`${i}-${p.slice(0, 24)}`} data-reveal>
              {p}
            </p>
          ))}
        </div>
      </div>

      <ul data-reveal aria-label="proof points" className="mt-16 grid border-y border-line sm:mt-24 sm:grid-cols-3">
        {PROOF.map((p, i) => (
          <li key={p} className={`py-5 text-[15px] text-mute sm:px-6 ${i ? 'border-t border-line sm:border-t-0 sm:border-l' : 'sm:pl-0'}`}>
            {p}
          </li>
        ))}
      </ul>

      <div data-reveal className="mt-16 sm:mt-20">
        <Link to="/contact" className="link-quiet text-[clamp(1.5rem,1.1rem+1.6vw,2.5rem)] font-bold tracking-[-0.03em]">
          let's work. →
        </Link>
      </div>
    </div>
  )
}
