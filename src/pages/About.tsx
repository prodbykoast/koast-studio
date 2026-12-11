import PageHeading from '../components/PageHeading.tsx'
import { useContent } from '../content/ContentContext.tsx'
import { usePageTitle } from '../usePageTitle.ts'

export default function About() {
  usePageTitle('about')
  const { about } = useContent()
  const BIO = about.bio.filter((p) => p.trim())
  const PHOTOS = about.tiles.map((t) => ({ ...t, w: t.wide ? 1800 : 1080, h: t.wide ? 1000 : 1080 }))

  return (
    <section className="mx-auto max-w-7xl px-5 py-16 sm:px-8 sm:py-24 lg:px-12">
      <PageHeading title="from coast to koast." />

      <div className="grid gap-10 md:grid-cols-12 md:gap-12">
        <figure className="md:col-span-6">
          <img
            src={about.photo.src}
            alt={about.photo.alt}
            width={1277}
            height={1920}
            className="aspect-[4/5] w-full bg-line object-cover"
          />
          {about.photo.caption && <figcaption className="mt-3 text-xs text-mute lowercase">{about.photo.caption}</figcaption>}
        </figure>
        <div className="space-y-6 text-base leading-relaxed text-paper/85 sm:text-lg md:col-span-6 md:self-end">
          {BIO.map((p, i) => (
            <p key={`${i}-${p.slice(0, 24)}`}>{p}</p>
          ))}
        </div>
      </div>

      <ul className="mt-16 grid gap-4 sm:mt-24 sm:grid-cols-2 sm:gap-6" aria-label="credentials">
        {PHOTOS.map((p, i) => (
          <li key={`${i}-${p.src}`} className={p.wide ? 'sm:col-span-2' : undefined}>
            <img
              src={p.src}
              alt={p.alt}
              width={p.w}
              height={p.h}
              loading="lazy"
              className={`${p.wide ? 'aspect-[9/5]' : 'aspect-square'} w-full bg-line object-cover`}
            />
          </li>
        ))}
      </ul>
    </section>
  )
}
