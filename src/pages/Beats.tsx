import BeatGrid from '../beats/BeatGrid.tsx'
import PageHead from '../components/PageHead.tsx'
import { beatstarsUrl } from '../content/defaults.ts'
import { useContent } from '../content/ContentContext.tsx'
import { usePageTitle } from '../usePageTitle.ts'

export default function Beats() {
  usePageTitle('beats')
  const { beats } = useContent()
  const STORE_URL = beatstarsUrl(beats.storeId)

  return (
    <div className="gutter page">
      <PageHead title="beats.">preview every beat right here. buy opens that beat on beatstars.</PageHead>

      <section aria-label="beat catalog">
        <BeatGrid storeUrl={STORE_URL} />
      </section>

      <section aria-labelledby="licenses-heading" className="section">
        <div data-reveal className="grid gap-4 border-t border-line pt-6 md:grid-cols-12 md:gap-8">
          <h2 id="licenses-heading" className="t-headline md:col-span-6">
            licenses.
          </h2>
          <p className="text-mute md:col-span-5 md:col-start-8">
            what each license covers. prices live on beatstars. bulk deals on leases: buy 2 get 1 free, buy 4 get 2 free.
          </p>
        </div>
        <ul data-reveal className="mt-10 grid gap-px overflow-hidden rounded-[8px] border border-line bg-line sm:grid-cols-2 xl:grid-cols-4">
          {beats.tiers.map((tier, i) => {
            const exclusive = /exclusive/i.test(tier.name)
            return (
              <li key={`${i}-${tier.name}`} className="flex flex-col bg-ink-3 p-6 sm:p-8">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="t-small text-dim tabular-nums">0{i + 1}</span>
                  {exclusive && <span className="t-label text-bone">make an offer</span>}
                </div>
                <h3 className="t-title mt-4">{tier.name}</h3>
                <p className="t-small mt-3 text-mute">{tier.description}</p>
                <ul className="t-small mt-6 space-y-2 border-t border-line pt-6 text-bone">
                  {tier.features
                    .filter((f) => f.trim())
                    .map((f, j) => (
                      <li key={`${j}-${f}`} className="flex gap-3">
                        <span aria-hidden="true" className="text-dim">
                          ·
                        </span>
                        <span>{f}</span>
                      </li>
                    ))}
                </ul>
              </li>
            )
          })}
        </ul>
        <div data-reveal className="mt-8">
          <a href={STORE_URL} target="_blank" rel="noopener noreferrer" className="link-quiet">
            view full store ↗
          </a>
        </div>
      </section>
    </div>
  )
}
