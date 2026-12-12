/**
 * Bar grid for seamless looping, measured from the decoded preview itself (pure, no DOM).
 *
 * The BPM in the feed says how long a bar should be; the audio says where bars actually start.
 * We find the first strong transient (t0), then look for a transient at every predicted bar line
 * t0 + k * bar. If the BPM is the real tempo, those transients sit on a straight line through k.
 * A least-squares fit gives the exact bar length in samples (fractional) and the residual says how
 * well the audio follows it. Section loops (4/8/16 bars) are only offered when the residual is
 * under half a millisecond across the beat: then loop points land on the same spot of the groove
 * every time and the seam is inaudible. Anything else (no BPM, tempo drift, a beat with no clear
 * hits on the bar lines, BPM rounded in the feed) -> `verified: false` -> full-beat loop only.
 */

export type Grid = {
  sampleRate: number
  /** first and last audible sample (preview files carry leading/trailing silence) */
  contentStart: number
  contentEnd: number
  /** first downbeat, in samples */
  t0: number
  /** bar length in samples (fractional; loop points are rounded per point, so no drift accrues) */
  bar: number
  /** whole bars from t0 to contentEnd */
  bars: number
  verified: boolean
  /** RMS distance of the measured bar lines from the fitted grid, ms */
  residualMs: number
  /** bar lines that had a clear transient */
  hits: number
  /** why the grid isn't verified, for the UI and the console */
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

  const base: Grid = { sampleRate, contentStart, contentEnd, t0: contentStart, bar: 0, bars: 0, verified: false, residualMs: Infinity, hits: 0, reason: null }
  if (contentEnd - contentStart < sampleRate) return { ...base, reason: 'preview too short' }
  if (!bpm || !Number.isFinite(bpm) || bpm < 40 || bpm > 250) return { ...base, reason: 'no bpm in the feed' }

  // transient energy: first difference (a crude high-pass that favours attacks), windowed
  const diff = new Float32Array(n)
  for (let i = 1; i < n; i++) diff[i] = Math.abs(mono[i] - mono[i - 1])
  const frames = Math.floor((n - WIN) / HOP)
  const env = new Float32Array(frames)
  for (let f = 0; f < frames; f++) {
    let s = 0
    const o = f * HOP
    for (let j = 0; j < WIN; j++) s += diff[o + j]
    env[f] = s
  }
  // onset strength: energy jump over the previous ~6ms, relative to the track's average energy
  // (linear, so the step out of leading silence can't dwarf every real hit)
  let mean = 0
  for (let f = 0; f < frames; f++) mean += env[f]
  mean = mean / Math.max(1, frames) || 1e-9
  const onset = new Float32Array(frames)
  let maxOnset = 0
  for (let f = 4; f < frames; f++) {
    let prev = 0
    for (let j = 1; j <= 4; j++) prev += env[f - j]
    const v = Math.max(0, env[f] - 1.5 * (prev / 4)) / mean
    onset[f] = v
    if (v > maxOnset) maxOnset = v
  }
  if (maxOnset <= 0) return { ...base, reason: 'no transients' }

  /**
   * Sample-accurate attack start near a frame: first sample reaching 30% of the local peak, and only
   * if it is a real transient (the 5ms after it are much louder than the 10ms before). Smooth audio
   * (pads, fades) returns null instead of a made-up position.
   */
  const ms = (x: number) => Math.round((sampleRate * x) / 1000)
  const attack = (f: number): number | null => {
    const from = Math.max(ms(10) + 1, f * HOP - WIN)
    const to = Math.min(n - ms(5) - 1, f * HOP + WIN * 2)
    let peak = 0
    for (let i = from; i < to; i++) peak = Math.max(peak, diff[i])
    if (peak <= 0) return null
    let at = -1
    for (let i = from; i < to; i++)
      if (diff[i] >= peak * 0.3) {
        at = i
        break
      }
    if (at <= from) return null // already loud at the window edge: no clean attack in here
    let before = 0
    for (let i = at - ms(10); i < at; i++) before += diff[i]
    before /= ms(10)
    let after = 0
    for (let i = at; i < at + ms(5); i++) after += diff[i]
    after /= ms(5)
    return after >= 4 * (before + 1e-9) ? at : null
  }
  /** Strongest onset within ±win samples of `at`, if it is a real hit. */
  const near = (at: number, win: number, min: number) => {
    const a = Math.max(4, Math.floor((at - win) / HOP))
    const b = Math.min(frames - 1, Math.ceil((at + win) / HOP))
    let best = -1
    for (let f = a; f <= b; f++) if (onset[f] >= min && (best < 0 || onset[f] > onset[best])) best = f
    return best < 0 ? null : attack(best)
  }

  // t0: the first strong, clean hit after the audio starts
  const strong = maxOnset * 0.5
  let t0: number | null = null
  for (let f = Math.floor(contentStart / HOP); f < frames && t0 === null; f++) if (onset[f] >= strong) t0 = attack(f)
  if (t0 === null) return { ...base, reason: 'no clear first downbeat' }

  const bar0 = (sampleRate * 60 * 4) / bpm
  const total = Math.floor((contentEnd - t0) / bar0)
  if (total < 4) return { ...base, t0, bar: bar0, bars: total, reason: 'shorter than 4 bars' }

  const win = Math.round(sampleRate * 0.03)
  const pts: [number, number][] = [[0, t0]]
  for (let k = 1; k <= total; k++) {
    const p = near(t0 + k * bar0, win, maxOnset * 0.3)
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
    const a = (sp - b * sk) / m
    return { a, b }
  }
  let use = pts
  let { a, b } = fit(use)
  // drop hits that aren't on the line (a snare or fill near the bar line), refit once
  const tol = sampleRate * 0.003
  use = pts.filter(([k, p]) => Math.abs(p - (a + b * k)) <= tol)
  if (use.length >= 2) ({ a, b } = fit(use))
  const rms = use.length ? Math.sqrt(use.reduce((s, [k, p]) => s + (p - (a + b * k)) ** 2, 0) / use.length) : Infinity
  const residualMs = (rms / sampleRate) * 1000
  // phase: the grid is anchored on a hit, which may be beat 2 (a snare). Previews almost always start
  // on bar 1, so if a beat line of the fitted grid falls on the first audible sample (±30ms), make
  // that the downbeat. Loops stay whole bars either way; this only decides where bar 1 sits.
  const beat = b / 4
  const back = Math.round((a - contentStart) / beat)
  if (back > 0 && back < 8 && Math.abs(a - back * beat - contentStart) <= ms(30)) a -= back * beat
  const bars = Math.floor((contentEnd - a) / b)
  const enough = use.length >= Math.max(4, Math.ceil(total * 0.3))
  const tempoOk = Math.abs(b / bar0 - 1) < 0.002 // the fit agrees with the feed's BPM
  const verified = enough && tempoOk && residualMs <= 0.5
  const reason = verified
    ? null
    : !enough
      ? 'not enough clear hits on the bar lines'
      : !tempoOk
        ? "the audio's tempo doesn't match the feed's bpm"
        : 'bar lines drift too much to lock a loop'
  return { ...base, t0: Math.round(a), bar: b, bars, verified, residualMs, hits: use.length, reason }
}

/** Loop points in samples for `len` bars starting at bar `from` (0-based). Null if it doesn't fit. */
export function sectionPoints(g: Grid, from: number, len: number): [number, number] | null {
  if (!g.verified || from < 0 || from + len > g.bars) return null
  return [Math.round(g.t0 + from * g.bar), Math.round(g.t0 + (from + len) * g.bar)]
}

/**
 * Whole-beat loop. Verified grid: from the first downbeat to the last whole bar, so even the full
 * loop is seamless. Otherwise the audible part of the file, with no claim about the seam.
 */
export function fullPoints(g: Grid): [number, number] {
  if (g.verified && g.bars >= 1) return [Math.round(g.t0), Math.round(g.t0 + g.bars * g.bar)]
  return [g.contentStart, g.contentEnd]
}
