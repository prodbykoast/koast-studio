import { STARTING_PRICE, type Beat } from './feed.ts'
import { splitTitle } from './format.ts'

// Search / filter / sort for /beats. Only fields the live feed returns: title (+ its type line),
// tags (metadata.tags + metadata.genres), bpm, key (metadata.keyNote), price, release timestamp.

export const BPM_BUCKETS = [
  { id: 'lt100', label: 'under 100', test: (b: number) => b < 100 },
  { id: '100-120', label: '100–120', test: (b: number) => b >= 100 && b < 120 },
  { id: '120-140', label: '120–140', test: (b: number) => b >= 120 && b < 140 },
  { id: '140up', label: '140+', test: (b: number) => b >= 140 },
] as const

// "popular" ranks by BeatStars play count (see popularity.ts); offered only when those counts load.
export const SORTS = [
  { id: 'new', label: 'newest' },
  { id: 'popular', label: 'most popular' },
  { id: 'az', label: 'a to z' },
  { id: 'bpm-asc', label: 'bpm: low to high' },
  { id: 'bpm-desc', label: 'bpm: high to low' },
  { id: 'price-asc', label: 'price: low to high' },
] as const
export type SortId = (typeof SORTS)[number]['id']

export type Filters = { q: string; bpm: string[]; key: string[]; price: string[]; tag: string[]; sort: SortId }
export const EMPTY: Filters = { q: '', bpm: [], key: [], price: [], tag: [], sort: 'new' }
export type Group = 'bpm' | 'key' | 'price' | 'tag'

export const priceValue = (b: Beat) => b.price ?? STARTING_PRICE
export const priceId = (b: Beat) => priceValue(b).toFixed(2)

const NOTE_ORDER = ['C', 'C#', 'Db', 'D', 'D#', 'Eb', 'E', 'F', 'F#', 'Gb', 'G', 'G#', 'Ab', 'A', 'A#', 'Bb', 'B']
export function keyOrder(a: string, b: string) {
  const [na, ma = ''] = a.split(' ')
  const [nb, mb = ''] = b.split(' ')
  return NOTE_ORDER.indexOf(na) - NOTE_ORDER.indexOf(nb) || ma.localeCompare(mb)
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')

function haystack(b: Beat) {
  const { name, sub } = splitTitle(b.title)
  return norm([b.title, name, sub ?? '', ...b.tags].join(' '))
}

function matchesGroup(b: Beat, f: Filters, g: Group): boolean {
  if (g === 'bpm') return !f.bpm.length || (b.bpm != null && BPM_BUCKETS.some((x) => f.bpm.includes(x.id) && x.test(b.bpm!)))
  if (g === 'key') return !f.key.length || (b.key != null && f.key.includes(b.key))
  if (g === 'price') return !f.price.length || f.price.includes(priceId(b))
  return !f.tag.length || f.tag.every((t) => b.tags.includes(t))
}

function matchesQuery(b: Beat, q: string) {
  const words = norm(q).split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const h = haystack(b)
  return words.every((w) => h.includes(w))
}

/** OR inside a group (any picked bpm range / key / price), AND across groups, tags and search words. */
export function matches(b: Beat, f: Filters, skip?: Group) {
  return matchesQuery(b, f.q) && (['bpm', 'key', 'price', 'tag'] as Group[]).every((g) => g === skip || matchesGroup(b, f, g))
}

export type PopMap = Map<string, { plays: number; sales: number }>

const SORTERS: Record<Exclude<SortId, 'popular'>, (a: Beat, b: Beat) => number> = {
  new: (a, b) => b.released - a.released,
  'bpm-asc': (a, b) => (a.bpm ?? Infinity) - (b.bpm ?? Infinity) || b.released - a.released,
  'bpm-desc': (a, b) => (b.bpm ?? -Infinity) - (a.bpm ?? -Infinity) || b.released - a.released,
  'price-asc': (a, b) => priceValue(a) - priceValue(b) || b.released - a.released,
  az: (a, b) => splitTitle(a.title).name.localeCompare(splitTitle(b.title).name, 'en', { sensitivity: 'base' }),
}

/** Most played first, then most sold, then newest. Without real counts: newest. */
const byPopularity = (pop: PopMap) => (a: Beat, b: Beat) => {
  const pa = pop.get(a.id)
  const pb = pop.get(b.id)
  return (pb?.plays ?? -1) - (pa?.plays ?? -1) || (pb?.sales ?? -1) - (pa?.sales ?? -1) || b.released - a.released
}

export function apply(beats: Beat[], f: Filters, pop?: PopMap | null) {
  const sorter = f.sort === 'popular' ? (pop?.size ? byPopularity(pop) : SORTERS.new) : (SORTERS[f.sort] ?? SORTERS.new)
  return beats.filter((b) => matches(b, f)).sort(sorter)
}

export type Option = { id: string; label: string; n: number }

/** Faceted counts: how many beats each option would show, given every other active filter. */
export function facets(beats: Beat[], f: Filters): Record<'bpm' | 'key' | 'price', Option[]> {
  const count = (g: Group, test: (b: Beat) => boolean) => beats.filter((b) => matches(b, f, g) && test(b)).length
  const keys = [...new Set(beats.map((b) => b.key).filter((k): k is string => !!k))].sort(keyOrder)
  const prices = [...new Set(beats.map(priceId))].sort((a, b) => +a - +b)
  return {
    bpm: BPM_BUCKETS.map((x) => ({ id: x.id, label: x.label, n: count('bpm', (b) => b.bpm != null && x.test(b.bpm)) })),
    key: keys.map((k) => ({ id: k, label: k, n: count('key', (b) => b.key === k) })),
    price: prices.map((p) => ({ id: p, label: `from $${p}`, n: count('price', (b) => priceId(b) === p) })),
  }
}

/** One tag format everywhere: no leading "#", single spaces, lowercase. */
export const cleanTag = (t: string) => t.replace(/^#+/, '').replace(/\s+/g, ' ').trim().toLowerCase()

/** Feed tags as shown, matched and counted: cleaned and de-duplicated ("#drake" and "drake" are one tag). */
export const cleanBeat = (b: Beat): Beat => ({ ...b, tags: [...new Set(b.tags.map(cleanTag).filter(Boolean))] })

export const filterCount = (f: Filters) => f.bpm.length + f.key.length + f.price.length + f.tag.length
export const isActive = (f: Filters) => filterCount(f) > 0 || f.q.trim() !== ''

// URL <-> filters, so a filtered view can be shared or bookmarked (web-design-guidelines: URL reflects state).
export function fromParams(p: URLSearchParams): Filters {
  const list = (k: string) =>
    (p.get(k) ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  const sort = p.get('sort') as SortId
  return {
    q: p.get('q') ?? '',
    bpm: list('bpm'),
    key: list('key'),
    price: list('price'),
    tag: [...new Set(list('tag').map(cleanTag).filter(Boolean))],
    sort: SORTS.some((s) => s.id === sort) ? sort : 'new',
  }
}

export function toParams(f: Filters): URLSearchParams {
  const p = new URLSearchParams()
  if (f.q) p.set('q', f.q)
  for (const k of ['bpm', 'key', 'price', 'tag'] as const) if (f[k].length) p.set(k, f[k].join(','))
  if (f.sort !== 'new') p.set('sort', f.sort)
  return p
}
