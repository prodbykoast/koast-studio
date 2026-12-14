import BeatGrid from '../beats/BeatGrid.tsx'
import PageHead from '../components/PageHead.tsx'
import PromoBar from '../components/PromoBar.tsx'
import { beatstarsUrl } from '../content/defaults.ts'
import { useContent } from '../content/ContentContext.tsx'
import { usePageMeta } from '../usePageMeta.ts'
import { PAGES } from '../seo.ts'
import { useEffect, useId, useState } from 'react'
import { useCart } from '../cart/CartContext.tsx'

export default function Beats() {
  usePageMeta(PAGES.beats)
  const { beats } = useContent()
  const STORE_URL = beatstarsUrl(beats.storeId)
  const { setStoreUrl } = useCart()
  useEffect(() => setStoreUrl(STORE_URL), [STORE_URL, setStoreUrl])

  const deal = beats.bulkDeals.trim()

  return (
    <>
    {deal && <PromoBar text={deal} />}
    <div className="gutter page">
      <PageHead title="beats." />

      <section aria-label="beat catalog">
        <BeatGrid storeUrl={STORE_URL} />
      </section>

      <section aria-labelledby="licenses-heading" className="section">
        <div data-reveal className="grid gap-4 border-t border-line pt-6 md:grid-cols-12 md:gap-8">
          <h2 id="licenses-heading" className="t-headline md:col-span-6">
            licenses.
          </h2>
          {beats.bulkDeals.trim() && <p className="text-mute md:col-span-5 md:col-start-8">{beats.bulkDeals}</p>}
        </div>
        {/* accordion: name always visible, tap to open the description + terms (copy unchanged) */}
        <ul data-reveal className="mt-8 border-t border-line">
          {beats.tiers.filter((t) => t.name.trim()).map((tier, i) => (
            <LicenseRow key={`${i}-${tier.name}`} tier={tier} n={i + 1} />
          ))}
        </ul>
        <div data-reveal className="mt-8">
          <a href={STORE_URL} target="_blank" rel="noopener noreferrer" className="link-quiet">
            view full store ↗
          </a>
        </div>
      </section>
    </div>
    </>
  )
}

type Tier = { name: string; description: string; features: string[] }

function LicenseRow({ tier, n }: { tier: Tier; n: number }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const exclusive = /exclusive/i.test(tier.name)
  return (
    <li className="border-b border-line">
      <h3>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((v) => !v)}
          className="grid min-h-16 w-full grid-cols-[2rem_minmax(0,1fr)_auto_24px] items-center gap-x-3 py-4 text-left"
        >
          <span className="t-small text-dim tabular-nums">{String(n).padStart(2, '0')}</span>
          <span className="t-title">{tier.name}</span>
          <span className="t-label text-bone">{exclusive ? 'make an offer' : ''}</span>
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" className={`acc-icon justify-self-end text-mute ${open ? 'is-open' : ''}`}>
            <path d="M1 7h12M7 1v12" fill="none" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        </button>
      </h3>
      <div id={id} role="region" aria-label={tier.name} className={`acc-panel ${open ? 'is-open' : ''}`} inert={!open}>
        <div className="min-h-0 overflow-hidden">
          <div className="grid gap-5 pb-6 pl-[calc(2rem+0.75rem)] md:grid-cols-12 md:gap-8">
            <p className="t-small text-mute md:col-span-6">{tier.description}</p>
            <ul className="t-small space-y-2 text-bone md:col-span-5 md:col-start-8">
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
          </div>
        </div>
      </div>
    </li>
  )
}
