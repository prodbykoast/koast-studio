import PageHeading from '../components/PageHeading.tsx'
import { beatstarsUrl } from '../content/defaults.ts'
import { useContent } from '../content/ContentContext.tsx'
import { usePageTitle } from '../usePageTitle.ts'

export default function Beats() {
  usePageTitle('beats')
  const { beats } = useContent()
  const BEATSTARS_URL = beatstarsUrl(beats.storeId)
  const TIERS = beats.tiers

  return (
    <>
      <section className="mx-auto max-w-7xl px-5 pt-16 sm:px-8 sm:pt-24 lg:px-12">
        <PageHeading title="beats." />
        <div className="border border-line bg-ink">
          <iframe
            src={BEATSTARS_URL}
            width="100%"
            height="800"
            title="koast beat store on beatstars"
            className="block w-full"
            loading="lazy"
          />
        </div>
        <div className="mt-6 flex justify-end">
          <a href={BEATSTARS_URL} target="_blank" rel="noopener noreferrer" className="link-underline text-sm lowercase">
            view full store ↗
          </a>
        </div>
      </section>

      <section aria-labelledby="licenses-heading" className="mx-auto max-w-7xl px-5 py-20 sm:px-8 sm:py-28 lg:px-12">
        <h2 id="licenses-heading" className="mb-10 text-3xl font-light tracking-tight lowercase sm:text-4xl">
          licenses.
        </h2>
        <ul className="grid gap-px border border-line bg-line sm:grid-cols-2 xl:grid-cols-4">
          {TIERS.map((tier, i) => (
            <li key={`${i}-${tier.name}`} className="flex flex-col bg-ink p-6 sm:p-8">
              <span className="text-xs text-mute tabular-nums">0{i + 1}</span>
              <h3 className="mt-3 text-xl font-medium tracking-tight lowercase">{tier.name}</h3>
              {tier.price && <p className="mt-2 text-lg tabular-nums">{tier.price}</p>}
              <p className="mt-4 text-sm leading-relaxed text-mute">{tier.description}</p>
              <ul className="mt-6 space-y-2 border-t border-line pt-6 text-sm">
                {tier.features.filter((f) => f.trim()).map((f, j) => (
                  <li key={`${j}-${f}`} className="flex gap-3">
                    <span aria-hidden="true" className="text-mute">·</span>
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}
