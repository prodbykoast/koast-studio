/**
 * Instagram / TikTok / YouTube as their real marks, drawn in bone (the brand is monochrome:
 * no brand hues). Icon-only links carry an aria-label (web-design-guidelines).
 */
import { MARKS, TIGHT } from './social-marks.ts'

type Social = { label: string; href: string }

// one source for the marks (social-marks.ts): the same data draws the server-rendered download page and email icons
const icon = (label: string, size?: { viewBox: string; w: number; h: number }) => {
  const m = MARKS[label]
  const attrs = m.attrs
  return (
    <svg
      viewBox={size?.viewBox ?? m.viewBox}
      width={size?.w ?? m.width}
      height={size?.h ?? m.height}
      fill={attrs.fill}
      stroke={attrs.stroke}
      strokeWidth={attrs['stroke-width']}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: m.inner }}
    />
  )
}
const ICONS: Record<string, true> = Object.fromEntries(Object.keys(MARKS).map((k) => [k, true]))
/* Tight variant: viewBoxes trimmed to the ink, so a glyph's visible edge is its box edge. Used where the row has to
   line up with something exactly (home: flush with the logo's "koast.studio"). */
const tight = (label: string) => icon(label, TIGHT[label])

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
            {icon(s.label.toLowerCase())}
          </a>
        </li>
      ))}
    </ul>
  )
}
