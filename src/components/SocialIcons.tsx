/**
 * Instagram / TikTok / YouTube as their real marks, drawn in bone (the brand is monochrome:
 * no brand hues). Icon-only links carry an aria-label (web-design-guidelines).
 */
import { cloneElement, type ReactElement, type SVGProps } from 'react'

type Social = { label: string; href: string }

const ICONS: Record<string, ReactElement> = {
  instagram: (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <rect x="2.75" y="2.75" width="18.5" height="18.5" rx="5.25" />
      <circle cx="12" cy="12" r="4.25" />
      <circle cx="17.4" cy="6.6" r="1.1" fill="currentColor" stroke="none" />
    </svg>
  ),
  tiktok: (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true">
      <path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z" />
    </svg>
  ),
  youtube: (
    <svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor" aria-hidden="true">
      <path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.6 12 3.6 12 3.6s-7.5 0-9.4.5A3 3 0 0 0 .5 6.2 31.4 31.4 0 0 0 0 12a31.4 31.4 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.5 9.4.5 9.4.5s7.5 0 9.4-.5a3 3 0 0 0 2.1-2.1A31.4 31.4 0 0 0 24 12a31.4 31.4 0 0 0-.5-5.8zM9.6 15.6V8.4l6.2 3.6-6.2 3.6z" />
    </svg>
  ),
}

/* Same marks with viewBoxes trimmed to their ink (measured with getBBox, stroke included) and ~10%
   smaller than the default set, so a glyph's visible edge is its box edge. Used where the row has
   to line up with something exactly (home: flush with the logo's "koast.studio"). */
const TIGHT: Record<string, { viewBox: string; w: number; h: number }> = {
  instagram: { viewBox: '1.85 1.85 20.3 20.3', w: 18.3, h: 18.3 },
  tiktok: { viewBox: '1.57 0 20.85 24', w: 18.8, h: 21.6 },
  youtube: { viewBox: '0 3.6 24 16.8', w: 23.4, h: 16.4 },
}
const tight = (label: string) => {
  const el = ICONS[label] as ReactElement<SVGProps<SVGSVGElement>>
  const t = TIGHT[label]
  return cloneElement(el, { viewBox: t.viewBox, width: t.w, height: t.h })
}

export default function SocialIcons({ socials, className = '', justified = false }: { socials: Social[]; className?: string; justified?: boolean }) {
  const known = socials.filter((s) => s.href && ICONS[s.label.toLowerCase()])
  if (!known.length) return null
  if (justified) {
    // three equal columns; the outer glyphs sit flush with the row's padded edges, the middle one
    // centred, so glyph-to-glyph the row spans exactly its content width. Cells stay >= 44px wide.
    const last = known.length - 1
    return (
      <ul className={`social-justified grid ${className}`} style={{ gridTemplateColumns: `repeat(${known.length}, minmax(0, 1fr))` }} aria-label="follow koast">
        {known.map((s, i) => (
          <li key={s.label} className="min-w-0">
            <a
              href={s.href}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={s.label.toLowerCase()}
              className={`icon-btn flex h-12 w-full items-center text-bone ${i === 0 ? 'justify-start' : i === last ? 'justify-end' : 'justify-center'}`}
            >
              {tight(s.label.toLowerCase())}
            </a>
          </li>
        ))}
      </ul>
    )
  }
  return (
    <ul className={`flex items-center gap-2 ${className}`} aria-label="follow koast">
      {known.map((s) => (
        <li key={s.label}>
          <a
            href={s.href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={s.label.toLowerCase()}
            className="icon-btn grid size-12 place-items-center text-bone"
          >
            {ICONS[s.label.toLowerCase()]}
          </a>
        </li>
      ))}
    </ul>
  )
}
