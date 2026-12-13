/**
 * Rhymes from Datamuse (free, no key, no account), ranked the way a writer reaches for them: common
 * words first (Datamuse's word frequency, per million words of English), obscure ones dropped.
 * Perfect rhymes lead; near rhymes only fill a thin list. Cached in memory and in this browser, so a
 * word is fetched once, ever.
 */
const API = 'https://api.datamuse.com/words'
const STORE = 'koast-rhymes-v2' // v2: frequency-ranked
const KEEP = 400 // cached words in localStorage
const SHOW = 12
const COMMON = 1 // per million: below this a word counts as obscure
const RARE = 0.05 // below this it's never shown

const mem = new Map<string, string[]>()
let loaded = false

function load() {
  if (loaded) return
  loaded = true
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) ?? '{}') as Record<string, string[]>
    for (const [k, v] of Object.entries(saved)) if (Array.isArray(v)) mem.set(k, v)
  } catch {
    // private mode or bad data: memory only
  }
}

function save() {
  try {
    const recent = [...mem.entries()].slice(-KEEP)
    localStorage.setItem(STORE, JSON.stringify(Object.fromEntries(recent)))
  } catch {
    // full or blocked: memory only
  }
}

/** "Bag," -> "bag"; null when there's nothing to rhyme (numbers, one letter). */
export function rhymeKey(word: string): string | null {
  const w = word.toLowerCase().replace(/[’']/g, "'").replace(/^[^a-z']+|[^a-z']+$/g, '')
  return w.length >= 2 && /[a-z]/.test(w) && /^[a-z']+$/.test(w) ? w : null
}

export function cachedRhymes(word: string): string[] | null {
  load()
  return mem.get(word) ?? null
}

type Hit = { word: string; score?: number; tags?: string[] }

async function ask(rel: string, word: string, max: number, signal?: AbortSignal): Promise<Hit[]> {
  const res = await fetch(`${API}?${rel}=${encodeURIComponent(word)}&md=f&max=${max}`, { signal })
  if (!res.ok) throw new Error(`datamuse ${res.status}`)
  return (await res.json()) as Hit[]
}

/** Uses per million words ("f:12.3" tag); null when Datamuse didn't say. */
const freq = (h: Hit): number | null => {
  const f = Number(h.tags?.find((t) => t.startsWith('f:'))?.slice(2))
  return Number.isFinite(f) ? f : null
}

/**
 * Order for a writer: common words by how common they are (Datamuse's score breaks near-ties),
 * then the less common ones; the very rare never. Pure, so it's tested on its own.
 */
export function rank(hits: Hit[], word: string): string[] {
  const seen = new Set<string>()
  const ok = hits.filter((h) => {
    const w = h.word.toLowerCase()
    const f = freq(h)
    if (!/^[a-z']+$/.test(w) || w === word || seen.has(w) || (f !== null && f < RARE)) return false
    seen.add(w)
    return true
  })
  const key = (h: Hit) => Math.log10((freq(h) ?? 0) + 0.01) + (h.score ?? 0) / 20000
  const common = ok.filter((h) => (freq(h) ?? 0) >= COMMON).sort((a, b) => key(b) - key(a))
  const rest = ok.filter((h) => (freq(h) ?? 0) < COMMON).sort((a, b) => key(b) - key(a))
  return [...common, ...rest].map((h) => h.word.toLowerCase())
}

export async function rhymes(word: string, signal?: AbortSignal): Promise<string[]> {
  load()
  const hit = mem.get(word)
  if (hit) return hit
  let list = rank(await ask('rel_rhy', word, 80, signal), word)
  if (list.length < 6) {
    const near = rank(await ask('rel_nry', word, 40, signal), word)
    list = [...list, ...near.filter((w) => !list.includes(w))]
  }
  const out = list.slice(0, SHOW)
  mem.delete(word)
  mem.set(word, out)
  save()
  return out
}

/**
 * The word to rhyme from the caret: the word the caret is in or just after on this line; on an
 * empty line, the last word of the line above (rhyme the bar you just wrote).
 */
export function targetWord(text: string, caret: number): string | null {
  const lineStart = text.lastIndexOf('\n', caret - 1) + 1
  let lineEnd = text.indexOf('\n', caret)
  if (lineEnd < 0) lineEnd = text.length
  const line = text.slice(lineStart, lineEnd)
  const col = caret - lineStart
  if (line.trim()) {
    const w = /[\w'’-]/
    let b = col
    while (b > 0 && !w.test(line[b - 1]) && !w.test(line[b] ?? '')) b-- // caret after a space: the word before
    let a = b
    while (a > 0 && w.test(line[a - 1])) a--
    let e = b
    while (e < line.length && w.test(line[e])) e++
    return rhymeKey(line.slice(a, e))
  }
  const above = text.slice(0, Math.max(0, lineStart - 1)).split('\n').reverse().find((l) => l.trim())
  const last = above?.trim().split(/\s+/).pop()
  return last ? rhymeKey(last) : null
}

/** Insert `word` at the caret (after the word the caret is in), spaced. Returns text and new caret. */
export function insertWord(text: string, caret: number, word: string): { text: string; caret: number } {
  let at = caret
  while (at < text.length && /[\w'’-]/.test(text[at])) at++
  const before = text.slice(0, at)
  const after = text.slice(at)
  const lead = before && !/\s$/.test(before) ? ' ' : ''
  const trail = after && !/^\s/.test(after) ? ' ' : ''
  const next = before + lead + word + trail + after
  return { text: next, caret: (before + lead + word).length }
}
