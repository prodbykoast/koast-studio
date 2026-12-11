import PageHead from '../components/PageHead.tsx'
import { KITS } from '../content/sounds.ts'
import { usePageTitle } from '../usePageTitle.ts'

export default function Sounds() {
  usePageTitle('sounds')

  return (
    <div className="gutter pb-24 sm:pb-32">
      <PageHead title="sounds." />

      <ul className="grid gap-x-8 gap-y-20 md:grid-cols-2">
        {KITS.map((kit) => (
          <li key={kit.title} data-reveal className="flex flex-col">
            <a href={kit.href} target="_blank" rel="noopener noreferrer" tabIndex={-1} aria-hidden="true" className="block">
              <img
                src={kit.cover}
                alt=""
                width={1200}
                height={1200}
                loading="lazy"
                className="clean aspect-square w-full rounded-[8px] border border-line object-cover"
              />
            </a>
            <div className="mt-6 flex items-start justify-between gap-4">
              <h2 className="text-2xl font-bold tracking-tight text-bone sm:text-3xl">{kit.title}</h2>
              {kit.tag && (
                <span className="mt-1 shrink-0 rounded-[6px] border border-line px-2.5 py-1 text-[11px] font-semibold tracking-[0.14em] text-bone">
                  {kit.tag}
                </span>
              )}
            </div>
            {kit.description.map((p, i) => (
              <p key={i} className="mt-4 max-w-[62ch] leading-relaxed text-mute">
                {p}
              </p>
            ))}
            <div className="mt-6 border-t border-line pt-5">
              <p className="t-label">Contents:</p>
              <ul className="mt-3 space-y-1 text-[15px] text-bone">
                {kit.contents.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
              <p className="mt-3 text-[15px] text-mute">{kit.total}</p>
            </div>
            {kit.placements.length > 0 && (
              <ul className="mt-5 space-y-3 border-t border-line pt-5">
                {kit.placements.map((p) => (
                  <li key={p}>
                    <p className="font-bold text-bone">{p}</p>
                    <p className="text-[13px] text-dim">Includes sounds from {kit.title}</p>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-auto pt-8">
              <a href={kit.href} target="_blank" rel="noopener noreferrer" className="btn-solid normal-case">
                {kit.cta} ↗
              </a>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
