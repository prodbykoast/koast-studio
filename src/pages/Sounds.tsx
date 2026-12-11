import PageHead from '../components/PageHead.tsx'
import { KITS } from '../content/sounds.ts'
import { usePageTitle } from '../usePageTitle.ts'

export default function Sounds() {
  usePageTitle('sounds')

  return (
    <div className="gutter pb-24 sm:pb-32">
      <PageHead title="sounds.">drum kits from koast.</PageHead>

      <ul className="grid gap-x-6 gap-y-14 sm:grid-cols-2">
        {KITS.map((kit) => {
          const cover = kit.cover ? (
            <img
              src={kit.cover}
              alt={`${kit.title} cover art`}
              width={1200}
              height={1200}
              loading="lazy"
              className="clean aspect-square w-full rounded-[8px] border border-line object-cover"
            />
          ) : (
            <div className="panel flex aspect-square w-full flex-col justify-between p-6 sm:p-8" aria-hidden="true">
              <span className="t-label">koast · drum kit</span>
              <span className="text-[clamp(2rem,6vw,4.5rem)] leading-[0.9] font-extrabold tracking-[-0.04em] break-words text-bone">
                {kit.title.split(/[\s([]/)[0]}
              </span>
            </div>
          )
          return (
            <li key={kit.title} data-reveal>
              {kit.href ? (
                <a href={kit.href} target="_blank" rel="noopener noreferrer" className="block" tabIndex={-1} aria-hidden="true">
                  {cover}
                </a>
              ) : (
                cover
              )}
              <div className="mt-5 flex items-start justify-between gap-4">
                <h2 className="text-xl font-bold tracking-tight text-bone sm:text-2xl">{kit.title}</h2>
                {kit.tag && (
                  <span className="shrink-0 rounded-[6px] border border-line px-2.5 py-1 text-[11px] font-semibold tracking-[0.14em] text-bone">
                    {kit.tag}
                  </span>
                )}
              </div>
              {kit.description.map((p, i) => (
                <p key={i} className="mt-3 max-w-[56ch] text-mute">
                  {p}
                </p>
              ))}
              {kit.href && (
                <a href={kit.href} target="_blank" rel="noopener noreferrer" className="btn-solid mt-6">
                  {kit.tag === 'FREE' ? 'download free' : 'get the kit'} ↗
                </a>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
