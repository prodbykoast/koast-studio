/**
 * The social marks (Instagram / TikTok / YouTube) as plain data: the single source for the site's SocialIcons
 * component and for the server-rendered download page and the email icons (functions/_lib/sales-render.ts).
 * Drawn in currentColor (bone on the site): the brand is monochrome, no brand hues.
 */
export type Mark = { viewBox: string; width: number; height: number; attrs: Record<string, string>; inner: string }

export const MARKS: Record<string, Mark> = {
  instagram: {
    viewBox: '0 0 24 24',
    width: 24,
    height: 24,
    attrs: { fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8' },
    inner: '<rect x="2.75" y="2.75" width="18.5" height="18.5" rx="5.25"></rect><circle cx="12" cy="12" r="4.25"></circle><circle cx="17.4" cy="6.6" r="1.1" fill="currentColor" stroke="none"></circle>',
  },
  tiktok: {
    viewBox: '0 0 24 24',
    width: 24,
    height: 24,
    attrs: { fill: 'currentColor' },
    inner:
      '<path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z"></path>',
  },
  youtube: {
    viewBox: '0 0 24 24',
    width: 26,
    height: 26,
    attrs: { fill: 'currentColor' },
    inner: '<path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.6 12 3.6 12 3.6s-7.5 0-9.4.5A3 3 0 0 0 .5 6.2 31.4 31.4 0 0 0 0 12a31.4 31.4 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.5 9.4.5 9.4.5s7.5 0 9.4-.5a3 3 0 0 0 2.1-2.1A31.4 31.4 0 0 0 24 12a31.4 31.4 0 0 0-.5-5.8zM9.6 15.6V8.4l6.2 3.6-6.2 3.6z"></path>',
  },
}

/** Same marks with viewBoxes trimmed to their ink (measured with getBBox, stroke included), ~10% smaller. */
export const TIGHT: Record<string, { viewBox: string; w: number; h: number }> = {
  instagram: { viewBox: '1.85 1.85 20.3 20.3', w: 18.3, h: 18.3 },
  tiktok: { viewBox: '1.57 0 20.85 24', w: 18.8, h: 21.6 },
  youtube: { viewBox: '0 3.6 24 16.8', w: 23.4, h: 16.4 },
}

/** A mark as an SVG string (server-rendered pages). */
export function markSvg(label: string, size?: { viewBox: string; w: number; h: number }): string {
  const m = MARKS[label]
  if (!m) return ''
  const attrs = Object.entries(m.attrs).map(([k, v]) => ` ${k}="${v}"`).join('')
  return `<svg viewBox="${size?.viewBox ?? m.viewBox}" width="${size?.w ?? m.width}" height="${size?.h ?? m.height}"${attrs} aria-hidden="true">${m.inner}</svg>`
}
