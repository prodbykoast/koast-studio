import PageHeading from '../components/PageHeading.tsx'
import { YOUTUBE_URL } from '../links.ts'
import { usePageTitle } from '../usePageTitle.ts'

const RELEASES = [
  {
    artist: 'K CAMP x PnB Rock',
    title: 'Life Has Changed',
    cover: '/assets/music-kcamp-pnb.webp',
    url: 'https://youtu.be/-vRAWtYTOhY',
    embed: 'https://www.youtube-nocookie.com/embed/-vRAWtYTOhY',
  },
  {
    artist: 'Shordie Shordie',
    title: 'A Life For Two',
    cover: '/assets/music-shordie.jpg',
    url: 'https://youtu.be/HiFo3DJ1cn4',
    embed: 'https://www.youtube-nocookie.com/embed/HiFo3DJ1cn4',
  },
  {
    artist: 'Yhung T.O.',
    title: 'Slidin',
    cover: '/assets/music-yhung.webp',
    url: 'https://youtu.be/fZ__YHzrZGk',
    embed: 'https://www.youtube-nocookie.com/embed/fZ__YHzrZGk',
  },
]

export default function Music() {
  usePageTitle('music')

  return (
    <section className="mx-auto max-w-7xl px-5 py-16 sm:px-8 sm:py-24 lg:px-12">
      <PageHeading title="featured releases.">Selected productions and recent work.</PageHeading>

      <ol className="space-y-20 sm:space-y-28">
        {RELEASES.map((r, i) => (
          <li key={r.url} className="grid gap-6 md:grid-cols-12 md:gap-8">
            <div className="md:col-span-4">
              <img
                src={r.cover}
                alt={`${r.artist} - ${r.title} cover art`}
                width={600}
                height={600}
                loading="lazy"
                className="aspect-square w-full bg-line object-cover"
              />
              <div className="mt-4 flex items-baseline gap-3">
                <span className="text-xs text-mute tabular-nums">0{i + 1}</span>
                <div className="min-w-0">
                  <h2 className="text-lg font-medium tracking-tight lowercase">{r.title}</h2>
                  <p className="text-sm text-mute lowercase">{r.artist}</p>
                </div>
              </div>
            </div>
            <div className="md:col-span-8">
              <div className="aspect-video w-full bg-line">
                <iframe
                  src={r.embed}
                  title={`${r.artist} - ${r.title} (YouTube)`}
                  className="h-full w-full"
                  loading="lazy"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  referrerPolicy="strict-origin-when-cross-origin"
                  allowFullScreen
                />
              </div>
              <a href={r.url} target="_blank" rel="noopener noreferrer" className="link-underline mt-3 inline-block text-sm text-mute lowercase hover:text-paper">
                watch on youtube ↗
              </a>
            </div>
          </li>
        ))}
      </ol>

      <div className="mt-24 flex flex-col gap-4 border-t border-line pt-10 sm:flex-row sm:items-center sm:justify-between">
        <a href={YOUTUBE_URL} target="_blank" rel="noopener noreferrer" className="link-underline text-lg lowercase">
          listen more ↗
        </a>
        <p className="text-sm text-mute lowercase">dive into koast: the producers — a playlist curated by Apple Music.</p>
      </div>
    </section>
  )
}
