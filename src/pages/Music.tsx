import PageHead from '../components/PageHead.tsx'
import LoopCover, { seconds } from '../components/LoopCover.tsx'
import { appleMusicEmbed, youtubeId } from '../content/defaults.ts'
import { useContent } from '../content/ContentContext.tsx'
import { usePageMeta } from '../usePageMeta.ts'
import { PAGES } from '../seo.ts'
import { PlayDisc, VideoFrame } from '../components/InlineVideo.tsx'
import { useId, useState } from 'react'

export default function Music() {
  usePageMeta(PAGES.music)
  const { music, contact } = useContent()
  const RELEASES = music.releases.map((r) => ({ ...r, id: youtubeId(r.url) }))
  const YOUTUBE_URL = contact.socials.find((s) => s.label === 'youtube')?.href || 'https://www.youtube.com/@prodbykoast'
  const playlistUrl = music.playlistUrl.trim()
  const playlistEmbed = appleMusicEmbed(playlistUrl)
  const playlistName = music.playlistName.trim().replace(/\.$/, '') || 'the playlist'
  const subtitle = music.subtitle.trim()

  return (
    <div className="page">
      <div className="gutter">
        <PageHead title="music.">{subtitle || null}</PageHead>

        {/* phones: compact rows (small cover, title / artist, play), like the beat rows */}
        <ol className="border-t border-line md:hidden">
          {RELEASES.map((r, i) => (
            <ReleaseRow key={`${i}-${r.url}`} release={r} n={i + 1} />
          ))}
        </ol>

        {/* tablet + desktop: the cover grid */}
        <ol className="hidden gap-x-4 gap-y-12 md:grid md:grid-cols-2 lg:grid-cols-3 lg:gap-x-6">
          {RELEASES.map((r, i) => (
            <li key={`${i}-${r.url}`} data-reveal>
              {r.id ? (
                <LoopCover id={r.id} cover={r.cover} title={`${r.artist} - ${r.title}`} start={seconds(r.loopStart)} end={seconds(r.loopEnd)} />
              ) : r.cover ? (
                <span className="frame clean block aspect-square">
                  <img draggable={false} src={r.cover} alt={`${r.artist} - ${r.title} cover art`} width={1080} height={1080} loading="lazy" className="h-full w-full object-cover" />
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

      <section aria-labelledby="playlist-heading" className="mt-[clamp(48px,2rem+3vw,96px)]">
        <div className="gutter">
          <div data-reveal className="grid gap-4 md:grid-cols-12 md:items-end md:gap-8">
            <div className="md:col-span-7">
              <p className="t-label">apple music</p>
              <h2 id="playlist-heading" className="t-headline mt-4">
                {playlistName}.
              </h2>
            </div>
            <p className="text-mute lowercase md:col-span-4 md:col-start-9">a playlist curated by apple music.</p>
          </div>
          {playlistEmbed ? (
            <iframe
              data-reveal
              src={playlistEmbed}
              title={`${playlistName} on apple music`}
              loading="lazy"
              height={450}
              allow="autoplay *; encrypted-media *; clipboard-write"
              sandbox="allow-forms allow-popups allow-same-origin allow-scripts allow-storage-access-by-user-activation allow-top-navigation-by-user-activation"
              className="clean mt-10 block h-[450px] w-full overflow-hidden rounded-[8px] border border-line bg-ink-3"
            />
          ) : (
            <a href={/^https?:\/\//i.test(playlistUrl) ? playlistUrl : 'https://music.apple.com/us/search?term=koast'} target="_blank" rel="noopener noreferrer" className="link-quiet mt-8 inline-block">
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

type Release = { title: string; artist: string; cover: string; url: string; id: string | null | undefined; loopStart: string; loopEnd: string }

function ReleaseRow({ release: r, n }: { release: Release; n: number }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const label = `${r.artist} - ${r.title}`
  return (
    <li className="border-b border-line py-3 last:border-b-0">
      <div className="grid grid-cols-[56px_minmax(0,1fr)_auto] items-center gap-x-4">
        <span className="frame clean block size-14">
          {r.cover ? <img draggable={false} src={r.cover} alt="" width={1080} height={1080} loading="lazy" decoding="async" className="h-full w-full object-cover" /> : null}
        </span>
        <div className="min-w-0">
          <h2 className="truncate text-lg leading-tight font-extrabold tracking-[-0.02em]">
            <span className="t-small mr-2 font-normal text-dim tabular-nums">{String(n).padStart(2, '0')}</span>
            {r.title}
          </h2>
          <p className="t-small mt-0.5 truncate text-mute">{r.artist}</p>
        </div>
        {r.id ? (
          <PlayDisc open={open} label={label} onClick={() => setOpen((v) => !v)} controls={id} />
        ) : (
          <a href={r.url} target="_blank" rel="noopener noreferrer" className="link-quiet t-small">
            open ↗
          </a>
        )}
      </div>
      {r.id && open && (
        <div className="mt-3">
          <VideoFrame id={id} videoId={r.id} title={label} />
        </div>
      )}
    </li>
  )
}
