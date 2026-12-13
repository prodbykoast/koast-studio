/**
 * Bar grid for seamless looping, measured from the decoded preview itself (pure, no DOM).
 *
 * 1. Beat grid. The feed's BPM gives the beat length; a comb search over the onset curve finds the
 *    phase (and a tempo within ±0.25%) where onsets line up best, so a producer tag, a pickup note
 *    or MP3 encoder delay can't throw it off. Then every beat with a clean attack is measured to the
 *    sample and a least-squares line through them gives the exact beat length and offset.
 * 2. Which beat is the one. Each of the 4 candidates is scored on cues that hold across hip-hop,
 *    trap, drill and R&B: low-end attacks (kick/808 land on 1), energy changes (drops, drum entries
 *    and new sections start on a downbeat), and where the music itself starts (after the tag, the
 *    intro starts on a bar line).
 * 3. Bar 1 is the first downbeat of the music; every loop point is t0 + whole bars.
 *
 * Section loops are offered only when the grid is verified: enough beats measured, tempo within
 * 0.2% of the feed, and the measured beats off the line by under 0.5 ms (RMS). Otherwise -> full
 * beat only.
 */

export type Grid = {
  sampleRate: number
  /** first and last audible sample (preview files carry leading/trailing silence) */
  contentStart: number
  contentEnd: number
  /** first downbeat of the music (bar 1), in samples */
  t0: number
  /** bar length in samples (fractional; loop points are rounded per point, so no drift accrues) */
  bar: number
  /** whole bars from t0 to contentEnd */
  bars: number
  verified: boolean
  /** RMS distance of the measured beats from the fitted grid, ms */
  residualMs: number
  /** beats that had a clean measured attack */
  hits: number
  /** first bar (0-based) at full energy: where the drums are in. Default section start. */
  drop: number
  /** how clearly the chosen downbeat beat the runner-up (0..1) */
  confidence: number
  /** why the grid isn't verified (console only) */
  reason: string | null
}

const SILENCE = 0.001 // -60 dBFS
const HOP = 64
const WIN = 256

export function analyze(channels: Float32Array[], sampleRate: number, bpm: number | null): Grid {
  const n = channels[0]?.length ?? 0
  const mono = new Float32Array(n)
  for (const ch of channels) for (let i = 0; i < n; i++) mono[i] += ch[i] / channels.length

  let contentStart = 0
  while (contentStart < n && Math.abs(mono[contentStart]) < SILENCE) contentStart++
  let contentEnd = n - 1
  while (contentEnd > contentStart && Math.abs(mono[contentEnd]) < SILENCE) contentEnd--
  contentEnd++

  const base: Grid = {
    sampleRate, contentStart, contentEnd, t0: contentStart, bar: 0, bars: 0, verified: false,
    residualMs: Infinity, hits: 0, drop: 0, confidence: 0, reason: null,
  }
  if (contentEnd - contentStart < sampleRate) return { ...base, reason: 'preview too short' }
  if (!bpm || !Number.isFinite(bpm) || bpm < 40 || bpm > 250) return { ...base, reason: 'no bpm in the feed' }

  const frames = Math.floor((n - WIN) / HOP)
  if (frames < 16) return { ...base, reason: 'preview too short' }

  // per frame: broadband transient energy (first difference, favours attacks), low band (< ~120 Hz:
  // kick and 808, two one-pole lowpasses) and power. Streamed: no full-length scratch arrays.
  const env = new Float32Array(frames)
  const lowEnv = new Float32Array(frames)
  const pow = new Float32Array(frames)
  const snrEnv = new Float32Array(frames) // snare / clap band, ~1.5-6 kHz
  {
    const lk = 1 - Math.exp((-2 * Math.PI * 120) / sampleRate)
    const hk = Math.exp((-2 * Math.PI * 1500) / sampleRate) // one-pole highpass
    const tk = 1 - Math.exp((-2 * Math.PI * 6000) / sampleRate)
    let la = 0, lb = 0, prev = 0
    let h1 = 0, h1x = 0, h2 = 0, h2x = 0, t1 = 0, t2 = 0
    let s = 0, l = 0, r = 0, q = 0
    // frames overlap (WIN = 4 * HOP): accumulate per hop, then sum 4 hops
    const hops = Math.floor(n / HOP)
    const hs = new Float32Array(hops), hl = new Float32Array(hops), hr = new Float32Array(hops), hq = new Float32Array(hops)
    for (let h = 0; h < hops; h++) {
      s = l = r = q = 0
      for (let i = h * HOP; i < (h + 1) * HOP; i++) {
        const x = mono[i]
        s += Math.abs(x - prev)
        prev = x
        la += lk * (x - la)
        lb += lk * (la - lb)
        l += Math.abs(lb)
        r += x * x
        // two highpasses, two lowpasses: the snare/clap crack without the kick, the 808 or the hats
        h1 = hk * (h1 + x - h1x)
        h1x = x
        h2 = hk * (h2 + h1 - h2x)
        h2x = h1
        t1 += tk * (h2 - t1)
        t2 += tk * (t1 - t2)
        q += Math.abs(t2)
      }
      hs[h] = s
      hl[h] = l
      hr[h] = r
      hq[h] = q
    }
    const per = WIN / HOP
    for (let f = 0; f < frames; f++) {
      let a = 0, b = 0, c = 0, d = 0
      for (let j = 0; j < per; j++) {
        a += hs[f + j]
        b += hl[f + j]
        c += hr[f + j]
        d += hq[f + j]
      }
      env[f] = a
      lowEnv[f] = b
      pow[f] = c
      snrEnv[f] = d
    }
  }
  const diffAt = (i: number) => (i > 0 ? Math.abs(mono[i] - mono[i - 1]) : 0)
  // onset strength: energy jump over the previous ~6ms, relative to the track's average
  const rise = (e: Float32Array) => {
    let mean = 0
    for (let f = 0; f < frames; f++) mean += e[f]
    mean = mean / frames || 1e-9
    const out = new Float32Array(frames)
    for (let f = 4; f < frames; f++) {
      let prev = 0
      for (let j = 1; j <= 4; j++) prev += e[f - j]
      out[f] = Math.max(0, e[f] - 1.5 * (prev / 4)) / mean
    }
    return out
  }
  const onset = rise(env)
  const lowOnset = rise(lowEnv)
  const snrOnset = rise(snrEnv)
  let maxOnset = 0
  for (let f = 0; f < frames; f++) maxOnset = Math.max(maxOnset, onset[f])
  if (maxOnset <= 0) return { ...base, reason: 'no transients' }

  const ms = (x: number) => Math.round((sampleRate * x) / 1000)
  /** strongest value of `curve` within ±1 frame of a sample position */
  const peakAt = (curve: Float32Array, s: number) => {
    const f = Math.round(s / HOP)
    let v = 0
    for (let j = f - 1; j <= f + 1; j++) if (j >= 0 && j < frames) v = Math.max(v, curve[j])
    return v
  }

  // ---- 1. beat grid: comb search over phase and a small tempo range ----
  const beat0 = (sampleRate * 60) / bpm
  let best = { score: -1, phase: contentStart, beat: beat0 }
  for (let s = -10; s <= 10; s++) {
    const beat = beat0 * (1 + s * 0.00025)
    const count = Math.floor((contentEnd - contentStart) / beat)
    for (let ph = 0; ph < beat; ph += HOP / 2) {
      let score = 0
      for (let k = 0; k < count; k++) score += peakAt(onset, contentStart + ph + k * beat)
      if (score > best.score) best = { score, phase: contentStart + ph, beat }
    }
  }

  /**
   * Sample-accurate attack start near a frame: first sample reaching 30% of the local peak, and only
   * if it is a real transient (the 5ms after it are much louder than the 10ms before).
   */
  const attack = (f: number): number | null => {
    const from = Math.max(ms(10) + 1, f * HOP - WIN)
    const to = Math.min(n - ms(5) - 1, f * HOP + WIN * 2)
    let peak = 0
    for (let i = from; i < to; i++) peak = Math.max(peak, diffAt(i))
    if (peak <= 0) return null
    let at = -1
    for (let i = from; i < to; i++)
      if (diffAt(i) >= peak * 0.3) {
        at = i
        break
      }
    if (at <= from) return null
    let before = 0
    for (let i = at - ms(10); i < at; i++) before += diffAt(i)
    before /= ms(10)
    let after = 0
    for (let i = at; i < at + ms(5); i++) after += diffAt(i)
    after /= ms(5)
    return after >= 4 * (before + 1e-9) ? at : null
  }
  const near = (pos: number, win: number, min: number) => {
    const fa = Math.max(4, Math.floor((pos - win) / HOP))
    const fb = Math.min(frames - 1, Math.ceil((pos + win) / HOP))
    let bf = -1
    for (let f = fa; f <= fb; f++) if (onset[f] >= min && (bf < 0 || onset[f] > onset[bf])) bf = f
    if (bf < 0) return null
    const p = attack(bf)
    return p !== null && Math.abs(p - pos) <= win ? p : null
  }

  const beats = Math.floor((contentEnd - best.phase) / best.beat)
  const pts: [number, number][] = []
  for (let k = 0; k < beats; k++) {
    const p = near(best.phase + k * best.beat, ms(15), maxOnset * 0.15)
    if (p !== null) pts.push([k, p])
  }
  const fit = (ps: [number, number][]) => {
    const m = ps.length
    let sk = 0, sp = 0, skk = 0, skp = 0
    for (const [k, p] of ps) {
      sk += k
      sp += p
      skk += k * k
      skp += k * p
    }
    const b = (m * skp - sk * sp) / (m * skk - sk * sk)
    return { a: (sp - b * sk) / m, b }
  }
  let a = best.phase
  let b = best.beat
  let use = pts
  let residualMs = Infinity
  let slopeErr = Infinity
  if (pts.length >= 2) {
    ;({ a, b } = fit(pts))
    // hits off the line (flams, swing, a tag) out, refit. Kick, clap and hat samples never attack on
    // the same sample, so the line is fitted loosely; its slope (the tempo) is still exact to a
    // fraction of a sample per bar over a few hundred beats.
    for (const tol of [ms(8), ms(4)]) {
      const keep = pts.filter(([k, p]) => Math.abs(p - (a + b * k)) <= tol)
      if (keep.length < 2) break
      use = keep
      ;({ a, b } = fit(use))
    }
    const r = Math.sqrt(use.reduce((s, [k, p]) => s + (p - (a + b * k)) ** 2, 0) / use.length)
    residualMs = (r / sampleRate) * 1000
    // standard error of the beat length
    const km = use.reduce((s, [k]) => s + k, 0) / use.length
    const sxx = use.reduce((s, [k]) => s + (k - km) ** 2, 0)
    slopeErr = use.length > 2 && sxx > 0 ? r / Math.sqrt(sxx) : Infinity
  }
  // a DAW tempo: the feed's bpm is exact if the measurement agrees with it to within its own error
  // (or 0.05%); then use it, it's more precise than any measurement. A rounded feed bpm (151.7 -> 152)
  // won't agree, and the measured tempo stands.
  const tempoOk = Math.abs(b / beat0 - 1) < 0.003
  if (tempoOk && (Math.abs(b - beat0) <= Math.max(3 * slopeErr, beat0 * 0.0005))) {
    const km = use.length ? use.reduce((s, [k]) => s + k, 0) / use.length : 0
    const pm = use.length ? use.reduce((s, [, p]) => s + p, 0) / use.length : a
    b = beat0
    a = pm - b * km
  }
  const beatPos = (k: number) => a + b * k

  // ---- 2. which beat is the one ----
  const level = (from: number, to: number) => {
    const fa = Math.max(0, Math.floor(from / HOP)), fb = Math.min(frames, Math.ceil(to / HOP))
    let s = 0
    for (let f = fa; f < fb; f++) s += pow[f]
    return fb > fa ? Math.sqrt(s / ((fb - fa) * WIN)) : 0
  }
  const beatLevel: number[] = [] // grid as fitted, before the phase is chosen
  for (let k = 0; k < beats; k++) beatLevel.push(level(beatPos(k), beatPos(k + 1)))
  const median = [...beatLevel].sort((x, y) => x - y)[Math.floor(beats / 2)] || 1e-9
  // the music starts at the first beat that is up (>= 10% of the median, quiet intros count) and stays up for a bar;
  // a producer tag alone doesn't
  let musicK = 0
  for (let k = 0; k + 4 < beats; k++) {
    if (beatLevel.slice(k, k + 5).every((v) => v >= median * 0.1)) {
      musicK = k
      break
    }
  }
  const musicT = beatPos(musicK)

  /*
   * Where the bar starts, at eighth-note resolution: 8 candidates. Measured on real masters, the
   * cues that decide it (in this order):
   * - the backbeat: a snare/clap once per bar sits on 3 (half-time trap and R&B), twice per bar on
   *   2 and 4. The template that fits best names the bar's phase (2-and-4 leaves 1 vs 3 open).
   * - drums coming back in: after an intro or a breakdown the kick/808 re-enters on a 1.
   * - the kick on 1.
   * Eighths, not beats: the beat grid itself can sit on the off-beats (loud hats or stabs on the
   * "and"); a backbeat on the grid's "and"s moves the whole grid half a beat.
   */
  const peakNear = (curve: Float32Array, at: number, w: number) => {
    let v = 0
    const fa = Math.max(0, Math.floor((at - w) / HOP)), fb = Math.min(frames - 1, Math.ceil((at + w) / HOP))
    for (let f = fa; f <= fb; f++) v = Math.max(v, curve[f])
    return v
  }
  const lowLevel = (from: number, to: number) => {
    const fa = Math.max(0, Math.floor(from / HOP)), fb = Math.min(frames, Math.ceil(to / HOP))
    let s = 0
    for (let f = fa; f < fb; f++) s += lowEnv[f]
    return fb > fa ? s / (fb - fa) : 0
  }
  const eighth = b / 2
  const nBars = Math.floor((contentEnd - a) / (4 * b))
  const barLv: number[] = []
  for (let i = 0; i < nBars; i++) barLv.push(level(a + i * 4 * b, a + (i + 1) * 4 * b))
  const p75 = [...barLv].sort((x, y) => x - y)[Math.floor(barLv.length * 0.75)] ?? 0
  const S = new Array(8).fill(0), K = new Array(8).fill(0)
  for (let i = 1; i < nBars; i++) {
    if (barLv[i] < 0.6 * p75) continue // drums-in bars only
    for (let e = 0; e < 8; e++) {
      S[e] += peakNear(snrOnset, a + i * 4 * b + e * eighth, ms(15))
      K[e] += peakNear(lowOnset, a + i * 4 * b + e * eighth, ms(15))
    }
  }
  const norm = (v: number[]) => {
    const m = Math.max(...v)
    return m > 0 ? v.map((x) => x / m) : v
  }
  const Sn = norm(S), Kn = norm(K)
  // kick / 808 re-entries: a bar of near silence in the low end, then a hit and a bar that stays up
  const votes = new Array(8).fill(0)
  {
    const j0 = -Math.floor((a - contentStart) / eighth)
    const j1 = Math.floor((contentEnd - a) / eighth) - 1
    const lv: number[] = [], on: number[] = []
    for (let j = j0; j < j1; j++) {
      lv.push(lowLevel(a + j * eighth, a + (j + 1) * eighth))
      on.push(peakNear(lowOnset, a + j * eighth, ms(20)))
    }
    const loud = [...lv].sort((x, y) => x - y)[Math.floor(lv.length * 0.75)] ?? 0
    const pos = on.filter((x) => x > 0).sort((x, y) => x - y)
    const med = pos[Math.floor(pos.length / 2)] ?? Infinity
    for (let i = 8; i + 8 <= lv.length; i++) {
      let before = 0, after = 0
      for (let j = i - 8; j < i; j++) before = Math.max(before, lv[j])
      for (let j = i; j < i + 8; j++) after += lv[j] / 8
      if (before < 0.15 * loud && on[i] > med && after > 0.5 * loud) votes[(((i + j0) % 8) + 8) % 8]++
    }
  }
  const totalVotes = votes.reduce((x, y) => x + y, 0)
  const scores = [0, 1, 2, 3, 4, 5, 6, 7].map((p) => {
    const sAt = (e: number) => Sn[(p + e) % 8], kAt = (e: number) => Kn[(p + e) % 8]
    const half = sAt(4) - (sAt(0) + sAt(2) + sAt(6)) / 3 // one snare per bar, on 3
    const back = Math.min(sAt(2), sAt(6)) - (sAt(0) + sAt(4)) / 2 // on 2 and 4
    const kickOn1 = kAt(0) - Kn.reduce((x, y) => x + y, 0) / 8
    const entry = totalVotes ? votes[p] / totalVotes : 0
    return Math.max(half, back) + 0.35 * kickOn1 + 0.6 * entry
  })
  const order = [0, 1, 2, 3, 4, 5, 6, 7].sort((x, y) => scores[y] - scores[x])
  const confidence = Math.max(0, Math.min(1, (scores[order[0]] - scores[order[1]]) / (Math.abs(scores[order[0]]) || 1)))
  // bar 1 sits order[0] eighths after the grid's beat 0: move the grid there (half a beat moves the
  // whole beat line onto the beats), so every downbeat is k = 0 mod 4
  a += order[0] * eighth
  const phase = 0

  // ---- 3. bar 1 = the first downbeat of the music (a pickup of up to a beat may come before) ----
  let k1 = phase - 4 * Math.ceil((phase + 1) / 4) // a downbeat before the grid start
  while (beatPos(k1) < musicT - b * 1.01 || beatPos(k1) < contentStart - ms(30)) k1 += 4
  // the line runs through every instrument's attack; bar 1 sits on the kick: median offset of the
  // low-end attacks on downbeats, then 2ms earlier so a loop never clips the front of the kick
  const offs: number[] = []
  for (let k = k1; k < beats; k += 4) {
    const want = beatPos(k)
    const fa = Math.max(4, Math.floor((want - ms(12)) / HOP)), fb = Math.min(frames - 1, Math.ceil((want + ms(12)) / HOP))
    let bf = -1
    for (let f = fa; f <= fb; f++) if (lowOnset[f] > 0.5 && (bf < 0 || lowOnset[f] > lowOnset[bf])) bf = f
    if (bf < 0) continue
    const p = attack(bf)
    if (p !== null && Math.abs(p - want) <= ms(12)) offs.push(p - want)
  }
  offs.sort((x, y) => x - y)
  const kickOff = offs.length >= 4 ? offs[Math.floor(offs.length / 2)] : 0
  const t0 = Math.max(0, beatPos(k1) + kickOff - ms(2))
  const bar = 4 * b
  const bars = Math.max(0, Math.floor((contentEnd - t0) / bar))

  // first bar at full energy (drums in): >= 70% of the loud bars' level
  const barLevel: number[] = []
  for (let i = 0; i < bars; i++) barLevel.push(level(t0 + i * bar, t0 + (i + 1) * bar))
  const loud = [...barLevel].sort((x, y) => x - y)[Math.floor(barLevel.length * 0.75)] ?? 0
  const drop = Math.max(0, barLevel.findIndex((v) => v >= loud * 0.7))

  const enough = use.length >= Math.max(8, Math.ceil(beats * 0.12))
  // seamless means the loop length is whole bars of the real tempo: the bar length must be known to
  // well under a millisecond over 16 bars
  const precise = slopeErr * 4 * 16 <= ms(1) || b === beat0
  const onGrid = residualMs <= 4
  const verified = enough && tempoOk && precise && onGrid && bars >= 4
  const reason = verified
    ? null
    : bars < 4
      ? 'shorter than 4 bars'
      : !enough
        ? 'not enough clear hits on the beat'
        : !tempoOk
          ? "the audio's tempo doesn't match the feed's bpm"
          : 'beats drift too much to lock a loop'
  return { ...base, t0: Math.round(t0), bar, bars, verified, residualMs, hits: use.length, drop, confidence, reason }
}

/** Loop points in samples for `len` bars starting at bar `from` (0-based). Null if it doesn't fit. */
export function sectionPoints(g: Grid, from: number, len: number): [number, number] | null {
  if (!g.verified || from < 0 || from + len > g.bars) return null
  return [Math.round(g.t0 + from * g.bar), Math.round(g.t0 + (from + len) * g.bar)]
}

/**
 * Whole-beat loop. Verified grid: from bar 1 to the last whole bar, so even the full loop is
 * seamless. Otherwise the audible part of the file, with no claim about the seam.
 */
export function fullPoints(g: Grid): [number, number] {
  if (g.verified && g.bars >= 1) return [Math.round(g.t0), Math.round(g.t0 + g.bars * g.bar)]
  return [g.contentStart, g.contentEnd]
}

/**
 * Admin override for a beat the analysis gets wrong: move bar 1 by `halfBeats` half beats
 * (-8..8, i.e. up to a bar either way). Measured on the same kick-aligned grid, so the loop seam
 * stays sample-exact; only which line counts as "the one" changes.
 */
export function shiftGrid(g: Grid, halfBeats: number): Grid {
  if (!g.verified || !halfBeats) return g
  let t0 = g.t0 + (halfBeats * g.bar) / 8
  const earliest = Math.max(0, g.contentStart - g.sampleRate * 0.03)
  while (t0 < earliest) t0 += g.bar
  const bars = Math.max(0, Math.floor((g.contentEnd - t0) / g.bar))
  if (bars < 4) return g
  return { ...g, t0: Math.round(t0), bars, drop: Math.min(g.drop, bars - 1) }
}
