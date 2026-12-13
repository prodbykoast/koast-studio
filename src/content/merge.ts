import { DEFAULTS, SECTION_KEYS, type LoopFix, type SiteContent } from './defaults.ts'

// Overrides come from the network, so trust nothing: a field only replaces its default
// when it has the same shape. Anything off falls back to the default value.

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

function mergeValue(def: unknown, over: unknown): unknown {
  if (over === undefined) return def
  if (typeof def === 'string') return typeof over === 'string' ? over : def
  if (typeof def === 'boolean') return typeof over === 'boolean' ? over : def
  if (Array.isArray(def)) {
    if (!Array.isArray(over)) return def
    const proto = def[0]
    if (proto === undefined) return def
    // each item is checked against the first default item's shape
    return over
      .map((item) => (typeof proto === 'string' ? (typeof item === 'string' ? item : null) : isObj(item) ? mergeValue(proto, item) : null))
      .filter((x) => x !== null)
  }
  if (isObj(def)) {
    if (!isObj(over)) return def
    const out: Obj = {}
    for (const k of Object.keys(def)) out[k] = mergeValue(def[k], over[k])
    return out
  }
  return def
}

/** Array items take missing fields from the first default item; blank them for new items. */
function blankMissing(def: unknown, over: unknown): unknown {
  if (Array.isArray(def) && Array.isArray(over) && isObj(def[0])) {
    const proto = def[0] as Obj
    return over.map((item) => {
      if (!isObj(item)) return item
      const filled: Obj = {}
      for (const k of Object.keys(proto)) {
        const pv = proto[k]
        filled[k] = k in item ? item[k] : typeof pv === 'string' ? '' : typeof pv === 'boolean' ? false : Array.isArray(pv) ? [] : pv
      }
      return filled
    })
  }
  if (isObj(def) && isObj(over)) {
    const out: Obj = { ...over }
    for (const k of Object.keys(def)) if (k in over) out[k] = blankMissing(def[k], over[k])
    return out
  }
  return over
}

/** Loop downbeat fixes: beat id -> half-beat shift, whole numbers in -8..8 only; last one per beat wins. */
function loopFixes(over: unknown): LoopFix[] {
  if (!Array.isArray(over)) return []
  const byId = new Map<string, number>()
  for (const f of over) {
    if (!isObj(f) || typeof f.id !== 'string' || !f.id.trim()) continue
    const n = f.shift
    if (typeof n === 'number' && Number.isInteger(n) && n >= -8 && n <= 8) byId.set(f.id.trim(), n)
  }
  return [...byId].map(([id, shift]) => ({ id, shift }))
}

export function mergeContent(overrides: unknown): SiteContent {
  if (!isObj(overrides)) return DEFAULTS
  const out = { ...DEFAULTS } as Record<string, unknown>
  for (const key of SECTION_KEYS) {
    const over = overrides[key]
    if (isObj(over)) out[key] = mergeValue(DEFAULTS[key], blankMissing(DEFAULTS[key], over))
  }
  const beats = overrides.beats
  if (isObj(beats)) out.beats = { ...(out.beats as SiteContent['beats']), loopFixes: loopFixes(beats.loopFixes) }
  return out as SiteContent
}
