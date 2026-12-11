import PageHead from '../components/PageHead.tsx'
import { KITS } from '../content/sounds.ts'
import { usePageTitle } from '../usePageTitle.ts'

export default function Sounds() {
  usePageTitle('sounds')

  return (
    <div className="gutter page">
      <PageHead title="sounds." />

      <ul className="grid gap-x-10 gap-y-24 md:grid-cols-2 lg:gap-x-16">
        {KITS.map((kit) => (
          <li key={kit.title} data-reveal className="flex flex-col">
            <a href={kit.href} target="_blank" rel="noopener noreferrer" tabIndex={-1} aria-hidden="true" className="block">
              <span className="frame clean block aspect-square">
                <img src={kit.cover} alt="" width={1200} height={1200} loading="lazy" className="h-full w-full object-cover" />
              </span>
            </a>

            <div className="mt-8 flex items-start justify-between gap-4">
              <h2 className="t-headline normal-case">{kit.title}</h2>
              {kit.tag && <span className="t-label mt-1 shrink-0 rounded-[6px] border border-line px-2.5 py-1.5 text-bone">{kit.tag}</span>}
            </div>

            <div className="mt-5 space-y-4 text-mute" style={{ maxWidth: 'var(--measure)' }}>
              {kit.description.map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </div>

            <dl className="mt-8 grid gap-6 border-t border-line pt-6 sm:grid-cols-2">
              <div>
                <dt className="t-label">Contents:</dt>
                <dd className="t-small mt-3 space-y-1 text-bone">
                  {kit.contents.map((c) => (
                    <p key={c}>{c}</p>
                  ))}
                  <p className="pt-2 text-mute">{kit.total}</p>
                </dd>
              </div>
              {kit.placements.length > 0 && (
                <div>
                  <dt className="t-label">used on</dt>
                  <dd className="mt-3 space-y-3">
                    {kit.placements.map((p) => (
                      <div key={p}>
                        <p className="t-small font-bold text-bone">{p}</p>
                        <p className="t-small text-dim">Includes sounds from {kit.title}</p>
                      </div>
                    ))}
                  </dd>
                </div>
              )}
            </dl>

            <div className="mt-auto pt-10">
              <a href={kit.href} target="_blank" rel="noopener noreferrer" className="btn-solid w-full normal-case sm:w-auto">
                {kit.cta} ↗
              </a>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
