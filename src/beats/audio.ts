import type { Beat } from './feed.ts'

/**
 * Where to play a beat's preview from: our own origin (functions/api/preview), which answers byte
 * ranges (iOS Safari needs them for <audio>) and needs no CORS (Web Audio reads it for seamless
 * loops). The BeatStars URL itself is the fallback. Vite dev has no functions: direct.
 */
export const playUrl = (b: Pick<Beat, 'id' | 'preview'>) => (import.meta.env.DEV ? b.preview : `/api/preview/${encodeURIComponent(b.id)}`)

/** Every source to try, best first, no repeats. */
export const playUrls = (b: Pick<Beat, 'id' | 'preview'>) => [...new Set([playUrl(b), b.preview].filter(Boolean))]
