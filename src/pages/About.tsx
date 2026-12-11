import PageHeading from '../components/PageHeading.tsx'
import { usePageTitle } from '../usePageTitle.ts'

const BIO = [
  'Koast is a music producer, songwriter, and engineer from San Jose, California, now based in Los Angeles. Raised in a household surrounded by music, he discovered production at the age of twelve after his father, DJ Jazzy C, introduced him to FL Studio. What started as making beats in his bedroom evolved into a full-time career.',
  'Over the past decade, Koast has produced records for artists including Roddy Ricch, E-40, YG, PnB Rock, K CAMP, SOB X RBE, 03 Greedo, and more. His work has accumulated over 120 million streams, earned an RIAA Gold certification, and been featured across major releases and platforms.',
  'Beyond artist collaborations, Koast is the founder of MAKE WAVS®, an independent creative studio focused on creating timeless music, sample libraries, and tools for producers and creatives.',
]

const PHOTOS = [
  { src: '/assets/about-photo-2.png', alt: 'Koast in the studio' },
  { src: '/assets/about-photo-3.png', alt: 'Koast portrait' },
  { src: '/assets/about-photo-4.png', alt: 'Koast at work' },
]

export default function About() {
  usePageTitle('about')

  return (
    <section className="mx-auto max-w-7xl px-5 py-16 sm:px-8 sm:py-24 lg:px-12">
      <PageHeading title="from coast to koast." />

      <div className="grid gap-10 md:grid-cols-12 md:gap-12">
        <figure className="md:col-span-6">
          <img
            src="/assets/koast-photo-jxgior.jpg"
            alt="Koast, music producer, portrait"
            width={1200}
            height={1500}
            className="aspect-[4/5] w-full bg-line object-cover"
          />
          <figcaption className="mt-3 text-xs text-mute lowercase">photo by @jxgior</figcaption>
        </figure>
        <div className="space-y-6 text-base leading-relaxed text-paper/85 sm:text-lg md:col-span-6 md:self-end">
          {BIO.map((p) => (
            <p key={p.slice(0, 24)}>{p}</p>
          ))}
        </div>
      </div>

      <ul className="mt-16 grid gap-4 sm:mt-24 sm:grid-cols-3 sm:gap-6" aria-label="photos">
        {PHOTOS.map((p) => (
          <li key={p.src}>
            <img src={p.src} alt={p.alt} width={800} height={1000} loading="lazy" className="aspect-[4/5] w-full bg-line object-cover" />
          </li>
        ))}
      </ul>
    </section>
  )
}
