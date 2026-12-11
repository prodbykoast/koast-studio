import PageHeading from '../components/PageHeading.tsx'
import { youtubeEmbed } from '../content/defaults.ts'
import { useContent } from '../content/ContentContext.tsx'
import { usePageTitle } from '../usePageTitle.ts'

export default function Music() {
  usePageTitle('music')
  const { music, contact } = useContent()
  const RELEASES = music.releases.map((r) => ({ ...r, embed: youtubeEmbed(r.url) }))
  const YOUTUBE_URL = contact.socials.find((s) => s.label === 'youtube')?.href || 'https://www.youtube.com/@prodbykoast'

  return (
    <section className="mx-auto max-w-7xl px-5 py-16 sm:px-8 sm:py-24 lg:px-12">
      <PageHeading title="featured releases.">Selected productions and recent work.</PageHeading>

      <ol className="space-y-20 sm:space-y-28">
        {RELEASES.map((r, i) => (
          <li key={`${i}-${r.url}`} className="grid gap-6 md:grid-cols-12 md:gap-8">
            <div className="md:col-span-4">
              {r.cover ? <img
                src={r.cover}
                alt={`${r.artist} - ${r.title} cover art`}
                width={600}
                height={600}
                loading="lazy"
                className="aspect-square w-full bg-line object-cover"
              /> : <div className="aspect-square w-full bg-line" aria-hidden="true" />}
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
                {r.embed && <iframe
                  src={r.embed}
                  title={`${r.artist} - ${r.title} (YouTube)`}
                  className="h-full w-full"
                  loading="lazy"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  referrerPolicy="strict-origin-when-cross-origin"
                  allowFullScreen
                />}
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
