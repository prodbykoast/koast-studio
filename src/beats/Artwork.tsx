import { useState } from 'react'

/** Square cover. If the image fails, the ink panel stays: never a broken-image icon. */
export default function Artwork({ src, className = '' }: { src: string; className?: string }) {
  const [failed, setFailed] = useState(false)
  return (
    <span className={`clean block overflow-hidden rounded-[6px] border border-line bg-ink-3 ${className}`}>
      {src && !failed && (
        <img draggable={false} src={src} alt="" width={160} height={160} loading="lazy" decoding="async" onError={() => setFailed(true)} className="h-full w-full object-cover" />
      )}
    </span>
  )
}
