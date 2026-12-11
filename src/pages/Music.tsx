import PageHead from '../components/PageHead.tsx'
import VideoFacade from '../components/VideoFacade.tsx'
import { APPLE_MUSIC_PLAYLIST_URL, appleMusicEmbed, youtubeId } from '../content/defaults.ts'
import { useContent } from '../content/ContentContext.tsx'
import { usePageTitle } from '../usePageTitle.ts'

const PLAYLIST_NAME = 'dive into koast: the producers'

export default function Music() {
  usePageTitle('music')
  const { music, contact } = useContent()
  const RELEASES = music.releases.map((r) => ({ ...r, id: youtubeId(r.url) }))
  const YOUTUBE_URL = contact.socials.find((s) => s.label === 'youtube')?.href || 'https://www.youtube.com/@prodbykoast'
  const playlistEmbed = appleMusicEmbed(APPLE_MUSIC_PLAYLIST_URL)

  return (
    <div className="pb-24 sm:pb-32">
      <div className="gutter">
        <PageHead title="music.">selected productions and recent work.</PageHead>

        <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {RELEASES.map((r, i) => (
            <li key={`${i}-${r.url}`} data-reveal>
              {r.id ? (
                <VideoFacade id={r.id} cover={r.cover} title={`${r.artist} - ${r.title}`} />
              ) : r.cover ? (
                <img src={r.cover} alt={`${r.artist} - ${r.title} cover art`} width={1080} height={1080} loading="lazy" className="clean aspect-square w-full rounded-[8px] border border-line object-cover" />
              ) : (
                <div className="panel aspect-square w-full" aria-hidden="true" />
              )}
              <div className="mt-3 flex items-baseline gap-3 pb-4">
                <span className="text-[13px] text-dim tabular-nums">0{i + 1}</span>
                <div className="min-w-0">
                  <h2 className="font-bold tracking-tight text-bone">{r.title}</h2>
                  <p className="text-[15px] text-mute">{r.artist}</p>
                </div>
              </div>
            </li>
          ))}
        </ol>
      </div>

      <section aria-labelledby="playlist-heading" className="mt-20 border-y border-line bg-ink py-14 sm:mt-28 sm:py-20">
        <div className="gutter">
          <div data-reveal className="flex flex-wrap items-end justify-between gap-6">
            <div>
              <p className="t-label">apple music</p>
              <h2 id="playlist-heading" className="t-headline mt-3">
                {PLAYLIST_NAME}.
              </h2>
              <p className="mt-3 text-mute lowercase">a playlist curated by apple music.</p>
            </div>
            {!playlistEmbed && (
              <a href="https://music.apple.com/us/search?term=koast" target="_blank" rel="noopener noreferrer" className="link-quiet">
                open in apple music ↗
              </a>
            )}
          </div>
          {playlistEmbed && (
            <iframe
              data-reveal
              src={playlistEmbed}
              title={`${PLAYLIST_NAME} on apple music`}
              loading="lazy"
              height={450}
              allow="autoplay *; encrypted-media *; clipboard-write"
              sandbox="allow-forms allow-popups allow-same-origin allow-scripts allow-storage-access-by-user-activation allow-top-navigation-by-user-activation"
              className="mt-10 block h-[450px] w-full overflow-hidden rounded-[8px] border border-line bg-ink-3"
            />
          )}
        </div>
      </section>

      <div data-reveal className="gutter mt-16 flex flex-col items-start gap-4 sm:mt-20 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-mute lowercase">more videos, breakdowns and sessions on youtube.</p>
        <a href={YOUTUBE_URL} target="_blank" rel="noopener noreferrer" className="btn-solid">
          listen more ↗
        </a>
      </div>
    </div>
  )
}
