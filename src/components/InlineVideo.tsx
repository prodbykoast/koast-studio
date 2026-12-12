/* A compact YouTube player: nothing loads until play is pressed, then a 16:9 player opens in place.
   Used by the music rows on phones and the "sounds heard on" rows. */
export function PlayDisc({ open, label, onClick, controls }: { open: boolean; label: string; onClick: () => void; controls: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={open}
      aria-controls={open ? controls : undefined}
      aria-label={open ? `close ${label}` : `play ${label}`}
      className="facade grid size-11 shrink-0 place-items-center"
    >
      <span className="play-btn play-btn--row" aria-hidden="true">
        {open ? (
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M2 2l8 8M10 2l-8 8" />
          </svg>
        ) : (
          <svg width="12" height="14" viewBox="0 0 20 22" fill="currentColor">
            <path d="M0 0 20 11 0 22Z" />
          </svg>
        )}
      </span>
    </button>
  )
}

export function VideoFrame({ id, videoId, title }: { id: string; videoId: string; title: string }) {
  return (
    <div id={id} className="frame clean aspect-video w-full bg-black">
      <iframe
        src={`https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0&playsinline=1`}
        title={`${title} (YouTube)`}
        className="h-full w-full"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
        referrerPolicy="strict-origin-when-cross-origin"
        allowFullScreen
      />
    </div>
  )
}
