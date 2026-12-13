/**
 * Turn a BeatStars HLS rendition into one plain audio file the site's player can play and decode.
 * Why: some tracks' `bundle.stream.url` is the producer's raw upload (a .wav or a tagged MP3) that
 * BeatStars won't serve publicly (403). Every track also has `bundle.hls.url`, the transcoded stream
 * BeatStars' own player uses. We read that playlist, fetch its segments and join them:
 *   MP3 or ADTS-AAC segments: joined as they are
 *   MPEG-TS segments: demuxed to the elementary audio (ADTS-AAC or MP3)
 *   fMP4 segments (EXT-X-MAP): init + fragments = one fragmented MP4
 * Encrypted playlists are not handled (returns null).
 */
export type Audio = { body: ArrayBuffer; type: string }
type Get = (url: string) => Promise<Response>

const MAX_SEGMENTS = 600
const MAX_BYTES = 25 * 1024 * 1024

/** What kind of audio a buffer holds, from its first bytes. */
export function sniff(b: Uint8Array): 'mp3' | 'aac' | 'ts' | 'mp4' | 'wav' | null {
  if (b.length < 12) return null
  if (b[0] === 0x47 && (b.length < 189 || b[188] === 0x47)) return 'ts'
  if (b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) {
    // ID3 tag: look at what follows it
    const size = ((b[6] & 0x7f) << 21) | ((b[7] & 0x7f) << 14) | ((b[8] & 0x7f) << 7) | (b[9] & 0x7f)
    const rest = b.subarray(10 + size)
    if (rest.length >= 2 && rest[0] === 0xff && (rest[1] & 0xf6) === 0xf0) return 'aac'
    return 'mp3'
  }
  if (b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return 'aac' // ADTS sync, layer 00
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return 'mp3' // MPEG audio frame sync
  const tag = String.fromCharCode(b[4], b[5], b[6], b[7])
  if (tag === 'ftyp' || tag === 'styp' || tag === 'moof') return 'mp4'
  if (String.fromCharCode(b[0], b[1], b[2], b[3]) === 'RIFF' && String.fromCharCode(b[8], b[9], b[10], b[11]) === 'WAVE') return 'wav'
  return null
}

export const MIME = { mp3: 'audio/mpeg', aac: 'audio/aac', mp4: 'audio/mp4', wav: 'audio/wav' } as const

/** Parse a playlist: variant URLs (master) or segment URLs (media), resolved against its URL. */
function parse(text: string, base: string) {
  const lines = text.split(/\r?\n/).map((l) => l.trim())
  if (lines[0] !== '#EXTM3U') return null
  const variants: { url: string; bw: number }[] = []
  const segments: string[] = []
  let map: string | null = null
  let encrypted = false
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    if (l.startsWith('#EXT-X-STREAM-INF')) {
      const bw = Number(/BANDWIDTH=(\d+)/.exec(l)?.[1] ?? 0)
      const next = lines.slice(i + 1).find((x) => x && !x.startsWith('#'))
      if (next) variants.push({ url: new URL(next, base).toString(), bw })
    } else if (l.startsWith('#EXT-X-KEY')) {
      if (!/METHOD=NONE/.test(l)) encrypted = true
    } else if (l.startsWith('#EXT-X-MAP')) {
      const u = /URI="([^"]+)"/.exec(l)?.[1]
      if (u) map = new URL(u, base).toString()
    } else if (l && !l.startsWith('#') && !variants.length) {
      segments.push(new URL(l, base).toString())
    }
  }
  return { variants, segments, map, encrypted }
}

export async function fromHls(url: string, get: Get, allowed: (u: string) => boolean): Promise<Audio | null> {
  let playlistUrl = url
  let pl: ReturnType<typeof parse> = null
  for (let depth = 0; depth < 3; depth++) {
    if (!allowed(playlistUrl)) return null
    const res = await get(playlistUrl)
    if (!res.ok) return null
    pl = parse(await res.text(), playlistUrl)
    if (!pl) return null
    if (!pl.variants.length) break
    // master playlist: the best variant
    playlistUrl = pl.variants.sort((a, b) => b.bw - a.bw)[0].url
    pl = null
  }
  if (!pl || pl.encrypted || !pl.segments.length || pl.segments.length > MAX_SEGMENTS) return null
  const urls = pl.map ? [pl.map, ...pl.segments] : pl.segments
  if (!urls.every(allowed)) return null

  const parts: Uint8Array[] = []
  let total = 0
  for (let i = 0; i < urls.length; i += 8) {
    const got = await Promise.all(
      urls.slice(i, i + 8).map(async (u) => {
        const r = await get(u)
        if (!r.ok) throw new Error(`segment ${r.status}`)
        return new Uint8Array(await r.arrayBuffer())
      }),
    ).catch(() => null)
    if (!got) return null
    for (const g of got) {
      total += g.length
      if (total > MAX_BYTES) return null
      parts.push(g)
    }
  }
  const joined = concat(parts, total)
  const kind = sniff(joined)
  if (kind === 'ts') {
    const a = demuxTs(joined)
    return a && normalize(a)
  }
  if (kind === 'mp3' || kind === 'aac' || kind === 'mp4') return normalize({ body: joined.buffer as ArrayBuffer, type: MIME[kind] })
  return null
}

function concat(parts: Uint8Array[], total: number) {
  const out = new Uint8Array(total)
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

/** MPEG-TS -> the elementary audio stream (ADTS-AAC or MP3). */
export function demuxTs(b: Uint8Array): Audio | null {
  let pmtPid = -1
  let audioPid = -1
  let kind: 'aac' | 'mp3' | null = null
  const out: Uint8Array[] = []
  let total = 0
  for (let o = 0; o + 188 <= b.length; o += 188) {
    if (b[o] !== 0x47) {
      // lost sync: find the next packet start
      let n = o + 1
      while (n + 188 <= b.length && !(b[n] === 0x47 && (n + 188 >= b.length || b[n + 188] === 0x47))) n++
      o = n - 188
      continue
    }
    const pusi = (b[o + 1] & 0x40) !== 0
    const pid = ((b[o + 1] & 0x1f) << 8) | b[o + 2]
    const afc = (b[o + 3] >> 4) & 0x3
    let p = o + 4
    if (afc === 2 || afc === 0) continue // no payload
    if (afc === 3) p += 1 + b[o + 4]
    if (p >= o + 188) continue
    if (pid === 0 && pmtPid < 0) {
      // PAT: first program's PMT pid
      const s = p + (pusi ? 1 + b[p] : 0)
      const secLen = ((b[s + 1] & 0x0f) << 8) | b[s + 2]
      for (let q = s + 8; q < s + 3 + secLen - 4; q += 4) {
        const prog = (b[q] << 8) | b[q + 1]
        if (prog !== 0) {
          pmtPid = ((b[q + 2] & 0x1f) << 8) | b[q + 3]
          break
        }
      }
    } else if (pid === pmtPid && audioPid < 0) {
      const s = p + (pusi ? 1 + b[p] : 0)
      const secLen = ((b[s + 1] & 0x0f) << 8) | b[s + 2]
      const infoLen = ((b[s + 10] & 0x0f) << 8) | b[s + 11]
      for (let q = s + 12 + infoLen; q < s + 3 + secLen - 4; ) {
        const st = b[q]
        const epid = ((b[q + 1] & 0x1f) << 8) | b[q + 2]
        const esLen = ((b[q + 3] & 0x0f) << 8) | b[q + 4]
        if (st === 0x0f) (audioPid = epid), (kind = 'aac')
        else if (st === 0x03 || st === 0x04) (audioPid = epid), (kind = 'mp3')
        if (audioPid >= 0) break
        q += 5 + esLen
      }
    } else if (pid === audioPid) {
      if (pusi) {
        // PES header: 00 00 01, stream id, length(2), flags(2), header length
        if (b[p] !== 0 || b[p + 1] !== 0 || b[p + 2] !== 1) continue
        p += 9 + b[p + 8]
      }
      if (p < o + 188) {
        const chunk = b.subarray(p, o + 188)
        out.push(chunk)
        total += chunk.length
      }
    }
  }
  if (!kind || !total) return null
  const body = concat(out, total)
  return { body: body.buffer as ArrayBuffer, type: MIME[kind] }
}

// ---- AAC -> flat M4A: exact duration and seeking in every <audio> (raw ADTS and fragmented MP4
// report a guessed or first-fragment duration). Samples are raw AAC access units, 1024 PCM frames each.

type Aac = { asc: Uint8Array; rate: number; channels: number; samples: Uint8Array[] }

const RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350]

/** ADTS stream -> AAC access units + its AudioSpecificConfig. */
export function adtsFrames(b: Uint8Array): Aac | null {
  const samples: Uint8Array[] = []
  let asc: Uint8Array | null = null
  let rate = 0, channels = 0
  let o = 0
  // skip a leading ID3 tag
  if (b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) o = 10 + (((b[6] & 0x7f) << 21) | ((b[7] & 0x7f) << 14) | ((b[8] & 0x7f) << 7) | (b[9] & 0x7f))
  while (o + 7 <= b.length) {
    if (b[o] !== 0xff || (b[o + 1] & 0xf6) !== 0xf0) {
      o++
      continue
    }
    const crcAbsent = b[o + 1] & 1
    const profile = (b[o + 2] >> 6) & 3
    const sri = (b[o + 2] >> 2) & 0xf
    const ch = ((b[o + 2] & 1) << 2) | (b[o + 3] >> 6)
    const len = ((b[o + 3] & 3) << 11) | (b[o + 4] << 3) | (b[o + 5] >> 5)
    const head = crcAbsent ? 7 : 9
    if (len < head || o + len > b.length || sri >= RATES.length) {
      o++
      continue
    }
    if (!asc) {
      const obj = profile + 1
      asc = new Uint8Array([(obj << 3) | (sri >> 1), ((sri & 1) << 7) | (ch << 3)])
      rate = RATES[sri]
      channels = ch || 2
    }
    samples.push(b.subarray(o + head, o + len))
    o += len
  }
  return asc && samples.length ? { asc, rate, channels, samples } : null
}

// minimal box reader
function boxes(b: Uint8Array, start: number, end: number) {
  const out: { type: string; s: number; e: number }[] = []
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  for (let o = start; o + 8 <= end; ) {
    let size = v.getUint32(o)
    const type = String.fromCharCode(b[o + 4], b[o + 5], b[o + 6], b[o + 7])
    let h = 8
    if (size === 1) {
      size = Number(v.getBigUint64(o + 8))
      h = 16
    } else if (size === 0) size = end - o
    if (size < h || o + size > end) break
    out.push({ type, s: o + h, e: o + size })
    o += size
  }
  return out
}
const find = (b: Uint8Array, s: number, e: number, path: string[]): { s: number; e: number } | null => {
  let cur = { s, e }
  for (const t of path) {
    const n = boxes(b, cur.s, cur.e).find((x) => x.type === t)
    if (!n) return null
    cur = n
  }
  return cur
}

/** Fragmented MP4 (init + moof/mdat pairs, AAC) -> AAC access units + config. */
export function fmp4Frames(b: Uint8Array): Aac | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const top = boxes(b, 0, b.length)
  const moov = top.find((x) => x.type === 'moov')
  if (!moov) return null
  const stsd = find(b, moov.s, moov.e, ['trak', 'mdia', 'minf', 'stbl', 'stsd'])
  const mdhd = find(b, moov.s, moov.e, ['trak', 'mdia', 'mdhd'])
  if (!stsd || !mdhd) return null
  // mp4a entry: 8 (stsd header) + 8 (box header) + 28 (audio sample entry), then esds
  const mp4a = boxes(b, stsd.s + 8, stsd.e).find((x) => x.type === 'mp4a')
  if (!mp4a) return null
  const channels = v.getUint16(mp4a.s + 16)
  const esds = boxes(b, mp4a.s + 28, mp4a.e).find((x) => x.type === 'esds')
  if (!esds) return null
  // find the DecoderSpecificInfo (tag 0x05) inside the ES descriptor
  let asc: Uint8Array | null = null
  for (let i = esds.s + 4; i < esds.e - 2; i++) {
    if (b[i] !== 0x05) continue
    let j = i + 1, len = 0
    for (let k = 0; k < 4; k++) {
      const c = b[j++]
      len = (len << 7) | (c & 0x7f)
      if (!(c & 0x80)) break
    }
    if (len > 0 && len < 8 && j + len <= esds.e) asc = b.slice(j, j + len)
    break
  }
  if (!asc) return null
  const rate = v.getUint32(mdhd.s + (b[mdhd.s] === 1 ? 20 : 12))
  // default sample size from trex, if any
  const trex = find(b, moov.s, moov.e, ['mvex', 'trex'])
  const defSize = trex ? v.getUint32(trex.s + 16) : 0
  const samples: Uint8Array[] = []
  for (let i = 0; i < top.length; i++) {
    if (top[i].type !== 'moof') continue
    const moof = top[i], mdat = top.slice(i + 1).find((x) => x.type === 'mdat')
    const traf = find(b, moof.s, moof.e, ['traf'])
    if (!traf || !mdat) continue
    const tfhd = boxes(b, traf.s, traf.e).find((x) => x.type === 'tfhd')
    let tfDef = defSize
    if (tfhd) {
      const f = v.getUint32(tfhd.s) & 0xffffff
      let p = tfhd.s + 8
      if (f & 0x1) p += 8
      if (f & 0x2) p += 4
      if (f & 0x8) p += 4
      if (f & 0x10) tfDef = v.getUint32(p)
    }
    for (const trun of boxes(b, traf.s, traf.e).filter((x) => x.type === 'trun')) {
      const f = v.getUint32(trun.s) & 0xffffff
      const n = v.getUint32(trun.s + 4)
      let p = trun.s + 8
      let data = mdat.s
      if (f & 0x1) {
        data = moof.s - 8 + v.getInt32(p)
        p += 4
      }
      if (f & 0x4) p += 4
      for (let k = 0; k < n; k++) {
        if (f & 0x100) p += 4
        let size = tfDef
        if (f & 0x200) (size = v.getUint32(p)), (p += 4)
        if (f & 0x400) p += 4
        if (f & 0x800) p += 4
        if (!size || data + size > b.length) return samples.length ? { asc, rate, channels, samples } : null
        samples.push(b.subarray(data, data + size))
        data += size
      }
    }
  }
  return samples.length ? { asc, rate, channels, samples } : null
}

function box(type: string, ...parts: (Uint8Array | number[])[]) {
  const body = parts.map((p) => (p instanceof Uint8Array ? p : new Uint8Array(p)))
  const size = 8 + body.reduce((n, p) => n + p.length, 0)
  const out = new Uint8Array(size)
  new DataView(out.buffer).setUint32(0, size)
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
  let o = 8
  for (const p of body) out.set(p, o), (o += p.length)
  return out
}
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
const u16 = (n: number) => [(n >>> 8) & 255, n & 255]
const zeros = (n: number) => new Array(n).fill(0)
const MATRIX = [...u32(0x10000), ...u32(0), ...u32(0), ...u32(0), ...u32(0x10000), ...u32(0), ...u32(0), ...u32(0), ...u32(0x40000000)]

/** AAC access units -> one flat .m4a (ftyp, moov, mdat). */
export function toM4a(a: Aac): Audio {
  const n = a.samples.length
  const dur = n * 1024
  const dataLen = a.samples.reduce((s, x) => s + x.length, 0)
  const desc = (tag: number, body: number[]) => [tag, 0x80, 0x80, 0x80, body.length, ...body]
  const dsi = desc(0x05, [...a.asc])
  const dcd = desc(0x04, [0x40, 0x15, 0, 0, 0, ...u32(0), ...u32(0), ...dsi])
  const esd = desc(0x03, [...u16(1), 0, ...dcd, ...desc(0x06, [2])])
  const esds = box('esds', [0, 0, 0, 0], esd)
  const mp4a = box('mp4a', zeros(6), u16(1), zeros(8), u16(a.channels), u16(16), zeros(4), u16(Math.min(a.rate, 65535)), u16(0), esds)
  const stsz = new Uint8Array(12 + 4 * n)
  const sv = new DataView(stsz.buffer)
  sv.setUint32(4, 0)
  sv.setUint32(8, n)
  a.samples.forEach((s, i) => sv.setUint32(12 + 4 * i, s.length))
  const stbl = (off: number) =>
    box(
      'stbl',
      box('stsd', [0, 0, 0, 0], u32(1), mp4a),
      box('stts', [0, 0, 0, 0], u32(1), u32(n), u32(1024)),
      box('stsc', [0, 0, 0, 0], u32(1), u32(1), u32(n), u32(1)),
      box('stsz', stsz),
      box('stco', [0, 0, 0, 0], u32(1), u32(off)),
    )
  const moov = (off: number) =>
    box(
      'moov',
      box('mvhd', [0, 0, 0, 0], u32(0), u32(0), u32(a.rate), u32(dur), u32(0x10000), u16(0x100), zeros(10), MATRIX, zeros(24), u32(2)),
      box(
        'trak',
        box('tkhd', [0, 0, 0, 3], u32(0), u32(0), u32(1), u32(0), u32(dur), zeros(8), u16(0), u16(0), u16(0x100), u16(0), MATRIX, u32(0), u32(0)),
        box(
          'mdia',
          box('mdhd', [0, 0, 0, 0], u32(0), u32(0), u32(a.rate), u32(dur), u16(0x55c4), u16(0)),
          box('hdlr', [0, 0, 0, 0], u32(0), [...'soun'].map((c) => c.charCodeAt(0)), zeros(12), [...'SoundHandler'].map((c) => c.charCodeAt(0)), [0]),
          box('minf', box('smhd', [0, 0, 0, 0], u16(0), u16(0)), box('dinf', box('dref', [0, 0, 0, 0], u32(1), box('url ', [0, 0, 0, 1]))), stbl(off)),
        ),
      ),
    )
  const ftyp = box('ftyp', [...'M4A '].map((c) => c.charCodeAt(0)), u32(0), [...'M4A mp42isom'].map((c) => c.charCodeAt(0)))
  const head = ftyp.length + moov(0).length + 8
  const mv = moov(head)
  const out = new Uint8Array(ftyp.length + mv.length + 8 + dataLen)
  out.set(ftyp, 0)
  out.set(mv, ftyp.length)
  let o = ftyp.length + mv.length
  new DataView(out.buffer).setUint32(o, 8 + dataLen)
  out.set([0x6d, 0x64, 0x61, 0x74], o + 4)
  o += 8
  for (const s of a.samples) out.set(s, o), (o += s.length)
  return { body: out.buffer as ArrayBuffer, type: MIME.mp4 }
}

/** Any audio we can produce -> the most playable form: AAC (ADTS or fMP4) becomes flat M4A. */
export function normalize(a: Audio): Audio {
  const b = new Uint8Array(a.body)
  try {
    if (a.type === MIME.aac) {
      const f = adtsFrames(b)
      if (f) return toM4a(f)
    } else if (a.type === MIME.mp4 && boxes(b, 0, b.length).some((x) => x.type === 'moof')) {
      const f = fmp4Frames(b)
      if (f) return toM4a(f)
    }
  } catch {
    // keep the original
  }
  return a
}
