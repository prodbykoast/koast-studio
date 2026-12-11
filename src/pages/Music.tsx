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
    <div className="page">
      <div className="gutter">
        <PageHead title="music.">selected productions and recent work.</PageHead>

        <ol className="grid gap-x-4 gap-y-12 sm:grid-cols-2 lg:grid-cols-3 lg:gap-x-6">
          {RELEASES.map((r, i) => (
            <li key={`${i}-${r.url}`} data-reveal>
              {r.id ? (
                <VideoFacade id={r.id} cover={r.cover} title={`${r.artist} - ${r.title}`} />
              ) : r.cover ? (
                <span className="frame clean block aspect-square">
                  <img src={r.cover} alt={`${r.artist} - ${r.title} cover art`} width={1080} height={1080} loading="lazy" className="h-full w-full object-cover" />
                </span>
              ) : (
                <div className="panel aspect-square w-full" aria-hidden="true" />
              )}
              <div className="mt-5 grid grid-cols-[2rem_minmax(0,1fr)] items-baseline">
                <span className="t-small text-dim tabular-nums">{String(i + 1).padStart(2, '0')}</span>
                <div className="min-w-0">
                  <h2 className="t-title">{r.title}</h2>
                  <p className="t-small mt-1 text-mute">{r.artist}</p>
                </div>
              </div>
            </li>
          ))}
        </ol>
      </div>

      <section aria-labelledby="playlist-heading" className="section border-y border-line py-[var(--space-head-top)]">
        <div className="gutter">
          <div data-reveal className="grid gap-4 md:grid-cols-12 md:items-end md:gap-8">
            <div className="md:col-span-7">
              <p className="t-label">apple music</p>
              <h2 id="playlist-heading" className="t-headline mt-4">
                {PLAYLIST_NAME}.
              </h2>
            </div>
            <p className="text-mute lowercase md:col-span-4 md:col-start-9">a playlist curated by apple music.</p>
          </div>
          {playlistEmbed ? (
            <iframe
              data-reveal
              src={playlistEmbed}
              title={`${PLAYLIST_NAME} on apple music`}
              loading="lazy"
              height={450}
              allow="autoplay *; encrypted-media *; clipboard-write"
              sandbox="allow-forms allow-popups allow-same-origin allow-scripts allow-storage-access-by-user-activation allow-top-navigation-by-user-activation"
              className="clean mt-10 block h-[450px] w-full overflow-hidden rounded-[8px] border border-line bg-ink-3"
            />
          ) : (
            <a href="https://music.apple.com/us/search?term=koast" target="_blank" rel="noopener noreferrer" className="link-quiet mt-8 inline-block">
              open in apple music ↗
            </a>
          )}
        </div>
      </section>

      <div data-reveal className="gutter mt-[var(--space-head-top)] flex flex-col items-start gap-6 sm:flex-row sm:items-center sm:justify-between">
        <p className="t-lead">more videos, breakdowns and sessions on youtube.</p>
        <a href={YOUTUBE_URL} target="_blank" rel="noopener noreferrer" className="btn-solid">
          listen more ↗
        </a>
      </div>
    </div>
  )
}
