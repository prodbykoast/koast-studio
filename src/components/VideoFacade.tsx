import { useState } from 'react'

/** Cover + round white play button. The YouTube player is only requested after a click. */
export default function VideoFacade({ id, cover, title }: { id: string; cover: string; title: string }) {
  const [active, setActive] = useState(false)

  if (active) {
    return (
      <div className="clean aspect-square w-full overflow-hidden rounded-[8px] border border-line bg-black">
        <iframe
          src={`https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`}
          title={`${title} (YouTube)`}
          className="h-full w-full"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          referrerPolicy="strict-origin-when-cross-origin"
          allowFullScreen
        />
      </div>
    )
  }

  return (
    <button
      type="button"
      onClick={() => setActive(true)}
      aria-label={`play ${title}`}
      className="facade clean group block aspect-square w-full overflow-hidden rounded-[8px] border border-line bg-ink-3"
    >
      {cover ? (
        <img src={cover} alt="" width={1080} height={1080} loading="lazy" className="h-full w-full object-cover" />
      ) : null}
      <span className="absolute inset-0 grid place-items-center">
        <span className="play-btn" aria-hidden="true">
          <svg width="20" height="22" viewBox="0 0 20 22" fill="currentColor">
            <path d="M0 0 20 11 0 22Z" />
          </svg>
        </span>
      </span>
    </button>
  )
}
