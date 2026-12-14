import { useEffect, useState } from 'react'
import { fetchBeats, type Beat } from './feed.ts'
import { cleanBeat } from './filters.ts'

/**
 * The beat catalog for the grid and every beat page, loaded once per visit and shared.
 * Order: live BeatStars feed -> the last good list this browser saw -> the server's last good
 * copy (/api/beats: D1, then the build snapshot) -> the snapshot file shipped with the site.
 * Never resolves empty while any of those has beats; rejects only if every source fails.
 */
export type Catalog = { beats: Beat[]; source: 'live' | 'browser' | 'server' | 'snapshot' }

const STORE_KEY = 'koast-beats-v1'
const LIVE_TIMEOUT = 15_000
let pending: Promise<Catalog> | null = null
let settled: Catalog | null = null

const valid = (v: unknown): v is Beat[] =>
  Array.isArray(v) && v.length > 0 && v.every((b) => b && typeof b === 'object' && typeof (b as Beat).id === 'string' && typeof (b as Beat).title === 'string')

async function live(): Promise<Beat[]> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), LIVE_TIMEOUT)
  try {
    const beats = await fetchBeats(ctrl.signal)
    if (!beats.length) throw new Error('feed returned no beats')
    return beats
  } finally {
    clearTimeout(timer)
  }
}

async function fromUrl(url: string): Promise<Beat[]> {
  const res = await fetch(url, { headers: { accept: 'application/json' } })
  if (!res.ok) throw new Error(`${url} ${res.status}`)
  const data = (await res.json()) as { beats?: unknown } | unknown[]
  const beats = Array.isArray(data) ? data : (data as { beats?: unknown }).beats
  if (!valid(beats)) throw new Error(`${url}: no beats`)
  return beats
}

function fromBrowser(): Beat[] {
  try {
    const v = JSON.parse(localStorage.getItem(STORE_KEY) ?? 'null') as { beats?: unknown } | null
    if (v && valid(v.beats)) return v.beats
  } catch {
    // storage blocked or corrupt
  }
  throw new Error('no saved catalog')
}

async function load(): Promise<Catalog> {
  const tidy = (beats: Beat[], source: Catalog['source']): Catalog => ({ beats: beats.map(cleanBeat), source })
  try {
    const beats = await live()
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ at: Date.now(), beats }))
    } catch {
      // storage full or blocked: fine, next visit just won't have the browser copy
    }
    return tidy(beats, 'live')
  } catch (e) {
    console.warn('[koast beats] live feed failed, using last good data', e)
  }
  try {
    return tidy(fromBrowser(), 'browser')
  } catch {
    /* next */
  }
  try {
    return tidy(await fromUrl('/api/beats'), 'server')
  } catch {
    /* next */
  }
  return tidy(await fromUrl('/beats-snapshot.json'), 'snapshot')
}

export function loadCatalog(retry = false): Promise<Catalog> {
  if (retry) pending = null
  pending ??= load().then(
    (c) => (settled = c),
    (e) => {
      pending = null
      throw e
    },
  )
  return pending
}

/** The catalog if it has already loaded this visit, else null (never fetches). */
export function loadedCatalog(): Catalog | null {
  return settled
}

type State = { status: 'loading' } | { status: 'ready'; catalog: Catalog } | { status: 'failed' }

export function useCatalog(attempt = 0): State {
  const [state, setState] = useState<State>(settled ? { status: 'ready', catalog: settled } : { status: 'loading' })
  useEffect(() => {
    let alive = true
    loadCatalog(attempt > 0).then(
      (catalog) => alive && setState({ status: 'ready', catalog }),
      () => alive && setState({ status: 'failed' }),
    )
    return () => {
      alive = false
    }
  }, [attempt])
  return state
}
