import PageHead from '../components/PageHead.tsx'
import BeatGrid from '../beats/BeatGrid.tsx'
import { beatstarsUrl } from '../content/defaults.ts'
import { useContent } from '../content/ContentContext.tsx'
import { usePageTitle } from '../usePageTitle.ts'

export default function Beats() {
  usePageTitle('beats')
  const { beats } = useContent()
  const STORE_URL = beatstarsUrl(beats.storeId)

  return (
    <div className="gutter pb-24 sm:pb-32">
      <PageHead title="beats.">press play to preview. buy takes you straight to that beat on beatstars.</PageHead>

      <section aria-label="beat catalog">
        <BeatGrid storeUrl={STORE_URL} />
      </section>

      <section aria-labelledby="licenses-heading" className="mt-20 sm:mt-28">
        <div data-reveal className="flex flex-wrap items-baseline justify-between gap-4">
          <h2 id="licenses-heading" className="t-headline">
            licenses.
          </h2>
          <p className="text-dim lowercase">what each license covers. prices are on beatstars. bulk deals on leases: buy 2 get 1 free, buy 4 get 2 free.</p>
        </div>
        <ul data-reveal className="mt-8 grid gap-px overflow-hidden rounded-[8px] border border-line bg-line sm:grid-cols-2 xl:grid-cols-4">
          {beats.tiers.map((tier, i) => {
            const exclusive = /exclusive/i.test(tier.name)
            return (
              <li key={`${i}-${tier.name}`} className="flex flex-col bg-ink-3 p-6 sm:p-8">
                <span className="text-[13px] text-dim tabular-nums">0{i + 1}</span>
                <h3 className="mt-3 text-xl font-bold tracking-tight text-bone">{tier.name}</h3>
                {exclusive && <p className="mt-2 text-bone lowercase">make an offer</p>}
                <p className="mt-4 text-[15px] leading-relaxed text-mute">{tier.description}</p>
                <ul className="mt-6 space-y-2 border-t border-line pt-6 text-[15px] text-bone">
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
        <div data-reveal className="mt-10">
          <a href={STORE_URL} target="_blank" rel="noopener noreferrer" className="link-quiet">
            view full store ↗
          </a>
        </div>
      </section>
    </div>
  )
}
